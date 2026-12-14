import type { ResponseInputItem } from 'openai/resources/responses/responses';
import type { ChatTurn } from '../types';
import { createClient } from './client';
import type { ChatProvider, StreamPart } from './prompt';

function splitTurns(turns: ChatTurn[]): { instructions: string; input: ResponseInputItem[] } {
  const system: string[] = [];
  const input: unknown[] = [];

  for (const turn of turns) {
    if (turn.role === 'system') {
      system.push(turn.content);
      continue;
    }
    if (turn.role === 'user') {
      if (typeof turn.content === 'string') {
        input.push({ role: 'user', content: turn.content });
      } else {
        input.push({
          role: 'user',
          content: turn.content.map((part) =>
            part.type === 'text'
              ? { type: 'input_text', text: part.text }
              : { type: 'input_image', image_url: part.dataUrl, detail: 'auto' },
          ),
        });
      }
      continue;
    }
    if (turn.role === 'assistant') {
      if (turn.content) input.push({ role: 'assistant', content: turn.content });
      for (const call of turn.toolCalls ?? []) {
        input.push({
          type: 'function_call',
          call_id: call.id,
          name: call.name,
          arguments: call.arguments,
        });
      }
      continue;
    }
    input.push({ type: 'function_call_output', call_id: turn.toolCallId, output: turn.content });
  }

  return { instructions: system.join('\n\n').trim(), input: input as ResponseInputItem[] };
}

interface FunctionCallItem {
  callId: string;
  name: string;
  arguments: string;
}

function asFunctionCall(item: unknown): FunctionCallItem | null {
  const value = item as { type?: string; call_id?: string; id?: string; name?: string; arguments?: string };
  if (value?.type !== 'function_call' || !value.name) return null;
  return {
    callId: value.call_id || value.id || `call_${Math.random().toString(36).slice(2, 10)}`,
    name: value.name,
    arguments: value.arguments ?? '',
  };
}

/**
 * OpenAI Responses API (/responses), also supported by gateways that implement it.
 * System turns become `instructions`, the rest become `input`.
 * `store: false` keeps the response out of the provider's server-side storage.
 */
export const responsesProvider: ChatProvider = {
  id: 'responses',
  label: 'Responses',

  async *stream({ turns, settings, signal, tools }) {
    const client = createClient(settings);
    const { instructions, input } = splitTurns(turns);

    const stream = await client.responses.create(
      {
        model: settings.model.trim(),
        input,
        stream: true,
        store: false,
        ...(instructions ? { instructions } : {}),
        ...(tools.length
          ? {
              tools: tools.map((tool) => ({
                type: 'function' as const,
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters,
                strict: false,
              })),
            }
          : {}),
      },
      { signal },
    );

    const calls = new Map<number, FunctionCallItem>();

    for await (const event of stream) {
      switch (event.type) {
        case 'response.output_text.delta':
          if (event.delta) yield { type: 'text', text: event.delta } satisfies StreamPart;
          break;

        case 'response.output_item.added': {
          const call = asFunctionCall(event.item);
          if (call) calls.set(event.output_index, call);
          break;
        }

        case 'response.function_call_arguments.delta': {
          const slot = calls.get(event.output_index);
          if (slot) slot.arguments += event.delta;
          break;
        }

        case 'response.output_item.done': {
          // The finished item carries the complete argument string.
          const call = asFunctionCall(event.item);
          if (call) calls.set(event.output_index, call);
          break;
        }

        case 'response.completed':
        case 'response.incomplete':
          break;

        case 'response.failed':
          throw new Error(event.response.error?.message ?? '模型返回失败');

        case 'error':
          throw new Error(event.message || '模型返回错误');

        default:
          break;
      }

      if (event.type === 'response.completed' || event.type === 'response.incomplete') {
        for (const [, call] of [...calls].sort((a, b) => a[0] - b[0])) {
          yield {
            type: 'tool_call',
            id: call.callId,
            name: call.name,
            arguments: call.arguments || '{}',
          } satisfies StreamPart;
        }
        return;
      }
    }

    for (const [, call] of [...calls].sort((a, b) => a[0] - b[0])) {
      yield { type: 'tool_call', id: call.callId, name: call.name, arguments: call.arguments || '{}' } satisfies StreamPart;
    }
  },
};