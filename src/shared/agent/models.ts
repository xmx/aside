import type { Settings } from '../types';
import { describeHttpFailure, errorDetail } from './errors-http';

interface ModelEntry {
  id?: string;
  name?: string;
  model?: string;
}

function endpointOf(baseUrl: string): string {
  return `${baseUrl.trim().replace(/\/+$/, '')}/models`;
}

function idsFrom(payload: unknown): string[] {
  const list = Array.isArray(payload)
    ? payload
    : ((payload as { data?: unknown; models?: unknown } | null)?.data ??
      (payload as { models?: unknown } | null)?.models);

  if (!Array.isArray(list)) return [];

  return list
    .map((entry) => {
      if (typeof entry === 'string') return entry;
      const model = entry as ModelEntry;
      return model?.id ?? model?.name ?? model?.model ?? '';
    })
    .map((id) => String(id).trim())
    .filter(Boolean);
}

/**
 * `GET {baseUrl}/models` — the one endpoint nearly every OpenAI compatible
 * server implements, so the settings form can offer a picker instead of
 * asking people to type model ids from memory.
 *
 * Runs in the panel rather than the service worker on purpose: the panel page
 * always reloads from disk, while an MV3 worker can still be running the
 * previous build. A plain JSON GET does not need the SDK, so this also keeps
 * `openai` out of the panel bundle.
 */
export async function listModels(
  config: Pick<Settings, 'baseUrl' | 'apiKey'>,
  signal?: AbortSignal,
): Promise<string[]> {
  const baseUrl = config.baseUrl.trim();
  if (!baseUrl) throw new Error('还没有配置 Base URL');

  const headers: Record<string, string> = { accept: 'application/json' };
  const key = config.apiKey.trim();
  if (key) headers.authorization = `Bearer ${key}`;

  let response: Response;
  try {
    response = await fetch(endpointOf(baseUrl), { headers, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('无法连接模型接口：请检查 Base URL、网络或代理。');
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    if (response.status === 404) {
      throw new Error('这个接口没有提供 /models（404），请手动填写模型名。');
    }
    throw new Error(describeHttpFailure(response.status, errorDetail(body)));
  }

  const payload = (await response.json().catch(() => null)) as unknown;
  const ids = [...new Set(idsFrom(payload))].sort((a, b) => a.localeCompare(b, 'en'));

  if (ids.length === 0) throw new Error('接口没有返回任何模型，请手动填写模型名。');

  return ids;
}