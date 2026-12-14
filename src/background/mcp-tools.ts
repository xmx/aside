import type { ToolSpec } from '../shared/agent/prompt';
import { callMcpTool, probeMcpServer, type McpToolInfo } from '../shared/mcp';
import type { McpServerConfig } from '../shared/types';

/** How long a probed tool list is reused before asking the server again. */
const CACHE_TTL = 5 * 60_000;
/** Models get confused (and the prompt gets expensive) past a few dozen tools. */
const MAX_TOOLS = 40;

interface CacheEntry {
  tools: McpToolInfo[];
  expires: number;
}

const cache = new Map<string, CacheEntry>();

export interface McpBinding {
  /** Name exposed to the model: `mcp__<server>__<tool>`. */
  wire: string;
  serverName: string;
  toolName: string;
  config: McpServerConfig;
  tool: ToolSpec;
}

export interface McpCallResult {
  ok: boolean;
  content: string;
  summary: string;
}

function slug(value: string): string {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'tool'
  );
}

function cacheKey(server: McpServerConfig): string {
  // Changing a header changes what the server answers, so it belongs in the key.
  const headers = (server.headers ?? [])
    .map((header) => `${header.name.trim().toLowerCase()}=${header.value}`)
    .join(',');
  return [server.id, server.url, server.transport, headers].join('|');
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'mcp';
  }
}

async function toolsOf(server: McpServerConfig): Promise<McpToolInfo[]> {
  const key = cacheKey(server);
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.tools;

  const result = await probeMcpServer(server);
  cache.set(key, { tools: result.tools, expires: Date.now() + CACHE_TTL });
  return result.tools;
}

/**
 * Connects to every enabled server and turns its tools into specs for the
 * model. A server that fails is skipped: one broken endpoint must not stop the
 * conversation.
 */
export async function loadMcpBindings(servers: McpServerConfig[]): Promise<McpBinding[]> {
  const enabled = (servers ?? []).filter((server) => server.enabled && server.url.trim());
  if (enabled.length === 0) return [];

  const lists = await Promise.all(
    enabled.map(async (server) => {
      try {
        return { server, tools: await toolsOf(server) };
      } catch (error) {
        console.warn(`[aside] MCP 服务器不可用：${server.name}`, error);
        return null;
      }
    }),
  );

  const bindings: McpBinding[] = [];
  const used = new Set<string>();

  for (const entry of lists) {
    if (!entry) continue;
    const serverSlug = slug(entry.server.name || hostOf(entry.server.url));

    for (const tool of entry.tools) {
      if (bindings.length >= MAX_TOOLS) return bindings;

      const base = `mcp__${serverSlug}__${slug(tool.name)}`.slice(0, 60);
      let wire = base;
      let suffix = 2;
      while (used.has(wire)) {
        wire = `${base.slice(0, 57)}_${suffix}`;
        suffix += 1;
      }
      used.add(wire);

      bindings.push({
        wire,
        serverName: entry.server.name || hostOf(entry.server.url),
        toolName: tool.name,
        config: entry.server,
        tool: {
          name: wire,
          description: `${tool.description ?? tool.title ?? tool.name}（来自 MCP 服务器 ${entry.server.name}）`,
          parameters: (tool.inputSchema as Record<string, unknown>) ?? { type: 'object', properties: {} },
        },
      });
    }
  }

  return bindings;
}

function formatResult(result: unknown): { content: string; ok: boolean } {
  const payload = result as
    | {
        content?: Array<{ type?: string; text?: string; data?: string; mimeType?: string; uri?: string; name?: string }>;
        isError?: boolean;
      }
    | null;

  const lines: string[] = [];
  for (const part of payload?.content ?? []) {
    if (part?.type === 'text' && part.text) {
      lines.push(part.text);
    } else if (part?.type === 'image') {
      lines.push(`（图片内容，${part.mimeType ?? 'image'}，${part.data?.length ?? 0} 字符 base64，未在对话中展示）`);
    } else if (part?.type === 'resource') {
      lines.push(`（资源 ${part.uri ?? part.name ?? ''}）`);
    } else {
      lines.push(JSON.stringify(part));
    }
  }

  const text = lines.join('\n\n').trim() || JSON.stringify(payload ?? null);
  return { content: text.length > 20_000 ? `${text.slice(0, 20_000)}…（已截断）` : text, ok: payload?.isError !== true };
}

/** Runs one `tools/call` for a binding, never throwing. */
export async function callMcpBinding(binding: McpBinding, rawArguments: string): Promise<McpCallResult> {
  let args: Record<string, unknown> = {};
  if (rawArguments.trim()) {
    try {
      args = JSON.parse(rawArguments) as Record<string, unknown>;
    } catch {
      return { ok: false, content: '工具参数不是合法 JSON', summary: '参数不是合法 JSON' };
    }
  }

  try {
    const result = await callMcpTool(binding.config, binding.toolName, args);
    const formatted = formatResult(result);
    return {
      ok: formatted.ok,
      content: formatted.content,
      summary: formatted.ok ? '已返回结果' : '工具执行失败',
    };
  } catch (error) {
    // Drop the cached tool list too: the server may have restarted.
    cache.delete(cacheKey(binding.config));
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, content: message, summary: message.split('\n')[0]?.slice(0, 80) ?? message };
  }
}