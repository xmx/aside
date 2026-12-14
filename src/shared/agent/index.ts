import type { ProviderId } from '../types';
import { openAIProvider } from './openai';
import type { ChatProvider } from './prompt';
import { responsesProvider } from './responses';

export const providers: Record<ProviderId, ChatProvider> = {
  openai: openAIProvider,
  responses: responsesProvider,
};

/** Unknown ids fall back to Chat Completions so the panel never renders nothing. */
export function resolveProvider(id: ProviderId | string): ChatProvider {
  return providers[id as ProviderId] ?? providers.openai;
}

export type { ChatProvider, ProviderRequest } from './prompt';
export { buildTurns } from './prompt';