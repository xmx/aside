import OpenAI from 'openai';
import type { Settings } from '../types';

/**
 * One client for both protocols. Point `baseUrl` at any OpenAI compatible
 * endpoint (OpenAI, DeepSeek, Moonshot, vLLM, Ollama, LM Studio, ...).
 *
 * The SDK is used in a browser/worker context, hence `dangerouslyAllowBrowser`.
 * Keys stay in local storage and are only ever sent to the configured endpoint.
 *
 * Only the endpoint + credentials are required here: listing models does not
 * need a model name, so that check lives in the providers instead.
 */
export function createClient(config: Pick<Settings, 'baseUrl' | 'apiKey'>): OpenAI {
  const baseURL = config.baseUrl.trim().replace(/\/+$/, '');
  if (!baseURL) throw new Error('还没有配置 Base URL');

  return new OpenAI({
    baseURL,
    // Some local servers ignore auth; the SDK still requires a non-empty value.
    apiKey: config.apiKey.trim() || 'Aside',
    dangerouslyAllowBrowser: true,
    maxRetries: 1,
  });
}