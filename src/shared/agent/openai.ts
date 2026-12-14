import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import type { ChatTurn, UserContentPart } from '../types';
import { createClient } from './client';
import type { ChatProvider, StreamPart } from './prompt';

function userContent(parts: UserContentPart[]) {
  return parts.map((part) =>
    part.type === 'text'
      ? ({ type: 'text', text: part.text } as const)
      : ({ type: 'image_url', image_url: { url: part.dataUrl, detail: 'auto' } } as const),
  );
}

function toMessages(turns: ChatTurn[]): ChatCompletionMessageParam[] {
  return turns.map((turn) => {
    if (turn.role === 'system') return { role: 'system', content: turn.content };
    if (turn.role === 'user') {
      return typeof turn.content === 'string'
        ? { role: 'user', content: turn.content }
        : { role: 'user', content: userContent(turn.content) };
    }
    if (turn.role === 'tool') {
      return { role: 'tool', tool_call_id: turn.toolCallId, content: turn.content };
    }
    return {
      role: 'assistant',
      content: turn.content || null,
      ...(turn.toolCalls?.length
        ? {
            tool_calls: turn.toolCalls.map((call) => ({
              id: call.id,
              type: 'function' as const,
              function: { name: call.name, arguments: call.arguments },
            })),
          }
        : {}),
    };
  });
}

/**
 * The classic /chat/completions protocol. Works with OpenAI, DeepSeek, Moonshot,
 * 通义千问兼容模式, vLLM, Ollama, LM Studio ...
 */
export const openAIProvider: ChatProvider = {
  id: 'openai',
  label: 'Chat Completions',

  async *stream({ turns, settings, signal, tools }) {
    const client = createClient(settings);
    const messages = toMessages(turns);

    const stream = await client.chat.completions.create(
      {
        model: settings.model.trim(),
        messages,
        stream: true,
        ...(tools.length
          ? {
              tools: tools.map((tool) => ({
                type: 'function' as const,
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                },
              })),
            }
          : {}),
      },
      { signal },
    );

    // Tool call deltas arrive in fragments keyed by an index.
    const pending = new Map<number, { id: string; name: string; arguments: string }>();

    for await (const chunk of stream) {
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) continue;

      if (delta.content) yield { type: 'text', text: delta.content } satisfies StreamPart;

      for (const fragment of delta.tool_calls ?? []) {
        const slot = pending.get(fragment.index) ?? { id: '', name: '', arguments: '' };
        if (fragment.id) slot.id = fragment.id;
        if (fragment.function?.name) slot.name = fragment.function.name;
        if (fragment.function?.arguments) slot.arguments += fragment.function.arguments;
        pending.set(fragment.index, slot);
      }
    }

    for (const [, call] of [...pending].sort((a, b) => a[0] - b[0])) {
      if (!call.name) continue;
      yield {
        type: 'tool_call',
        id: call.id || `call_${Math.random().toString(36).slice(2, 10)}`,
        name: call.name,
        arguments: call.arguments || '{}',
      } satisfies StreamPart;
    }
  },
};