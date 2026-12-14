import type { ChatMessage, PageContext, Result } from './types';

/** Name of the long lived port used for streaming agent output. */
export const AGENT_PORT = 'aside.agent';

export type RuntimeRequest =
  | { type: 'panel.open' }
  | { type: 'page.context'; tabId?: number }
  | { type: 'prompt.dispatch'; prompt: string }
  /** Returns the running workerAs build id, so the panel can spot a stale worker. */
  | { type: 'ping' };

/** Panel → worker messages on the agent port. */
export interface AgentRun {
  type: 'run';
  messages: ChatMessage[];
  pageContext: PageContext | null;
}

export interface AgentCancel {
  type: 'cancel';
}

/** The user's reply to an `ask` event. */
export interface AgentAnswer {
  type: 'answer';
  id: string;
  answer: string;
}

export type AgentInbound = AgentRun | AgentCancel | AgentAnswer;

export type AgentEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; id: string; name: string; status: 'start' | 'ok' | 'error'; detail?: string }
  /** The run is paused until the user answers. */
  | {
      type: 'ask';
      id: string;
      question: string;
      options: Array<{ label: string; description?: string }>;
      allowFreeText: boolean;
    }
  | { type: 'done'; cancelled: boolean }
  | { type: 'error'; error: string };

/**
 * Sends a request to the service worker and unwraps the { ok, data } envelope.
 */
export async function request<T = unknown>(message: RuntimeRequest): Promise<T> {
  const response = (await chrome.runtime.sendMessage(message)) as Result<T> | undefined;
  if (!response) throw new Error('后台没有响应');
  if (!response.ok) throw new Error(response.error);
  return response.data;
}

export function connectAgent(): chrome.runtime.Port {
  return chrome.runtime.connect({ name: AGENT_PORT });
}