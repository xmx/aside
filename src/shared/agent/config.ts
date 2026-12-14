import type { Settings } from '../types';

/**
 * What still has to be filled in before the panel can talk to a model.
 * Returns a short, user-facing sentence, or null when the setup is usable.
 *
 * The API key is only required for hosted vendors — local servers such as
 * Ollama or LM Studio accept any value, so an empty key is not an error there.
 */
export function checkConfig(settings: Settings): string | null {
  const baseUrl = settings.baseUrl.trim();
  if (!baseUrl) return '还没有连接模型，先填写 Base URL';

  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return 'Base URL 不是合法地址';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return 'Base URL 需要是 http(s) 地址';
  }

  if (!settings.model.trim()) return '还没有填写模型名称';

  const hosted = /(^|\.)openai\.com$/i.test(url.hostname);
  if (hosted && !settings.apiKey.trim()) return '还没有填写 API Key';

  return null;
}