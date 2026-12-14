import { VERSION } from './build';
import type { McpServerConfig } from './types';

/**
 * A small MCP client, enough to configure a server, connect and list its tools.
 *
 * Two transports are supported:
 * - `http`: Streamable HTTP (2025-06-18). One POST per JSON-RPC message; the
 *   reply is either `application/json` or an SSE stream carrying the response.
 * - `sse`: the legacy HTTP+SSE transport. A GET stream first announces an
 *   `endpoint` event; messages are POSTed there and replies arrive on the
 *   stream.
 *
 * Everything is plain `fetch`, so the panel can use it directly (no worker).
 */
export const MCP_PROTOCOL_VERSION = '2025-06-18';

export interface McpToolInfo {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    [key: string]: unknown;
  };
}

export interface McpProbeResult {
  protocolVersion?: string;
  serverInfo?: { name?: string; version?: string; title?: string } | null;
  capabilities?: unknown;
  tools: McpToolInfo[];
}

interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: JsonRpcError;
}

const REQUEST_TIMEOUT = 15_000;
const MAX_PAGES = 10;

export class McpError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = 'McpError';
  }
}

// --- SSE parsing ----------------------------------------------------------

interface SseEvent {
  event: string;
  data: string;
}

async function* readSse(response: Response): AsyncGenerator<SseEvent> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('响应没有可读的流');

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        let event = 'message';
        const data: string[] = [];
        for (const line of chunk.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        }
        if (data.length > 0) yield { event, data: data.join('\n') };

        boundary = buffer.indexOf('\n\n');
      }
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

// --- helpers --------------------------------------------------------------

/** Whatever the server needs: `Authorization`, `X-Api-Key`, `Cookie`, ... */
function customHeaders(config: McpServerConfig): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const header of config.headers ?? []) {
    const name = header.name.trim().toLowerCase();
    if (!name) continue;
    headers[name] = header.value;
  }
  return headers;
}

function baseHeaders(config: McpServerConfig): Record<string, string> {
  return {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    // Custom headers go last: they may override the defaults on purpose.
    ...customHeaders(config),
  };
}

/** Raw, unformatted failure text: the user asked for the original error. */
async function httpFailure(response: Response, what: string): Promise<Error> {
  const body = await response.text().catch(() => '');
  return new Error(
    `${what}失败：HTTP ${response.status} ${response.statusText}${body ? `\n${body.slice(0, 800)}` : ''}`,
  );
}

function rpcFailure(message: JsonRpcMessage): never {
  const error = message.error;
  const detail = error?.data ? `\n${JSON.stringify(error.data).slice(0, 500)}` : '';
  throw new McpError(`${error?.message ?? 'MCP 返回了错误'}${detail ? `\n${detail}` : ''}`, error?.code, error?.data);
}

/**
 * `fetch` failures in a browser are all `TypeError: Failed to fetch`, whether
 * the port is closed, the host is wrong or the certificate is self-signed —
 * and an extension cannot opt out of TLS validation. So spell out the likely
 * causes instead of handing the user that one opaque sentence.
 */
function describeNetworkFailure(url: string, error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  let host = url;
  let secure = false;
  try {
    const parsed = new URL(url);
    host = parsed.host;
    secure = parsed.protocol === 'https:';
  } catch {
    // Keep the raw url in the message.
  }

  const loopback = /^(localhost|127\.|0\.0\.0\.0|\[::1\])(:|$)/i.test(host);
  const tail = `（原始错误：${detail}）`;

  if (secure) {
    return loopback
      ? `连不上 ${host}：可能是证书不被信任（自签名），也可能是服务没启动 —— 扩展无法跳过 TLS 校验。` +
          `首选 mkcert -install 让系统信任这张证书；如果服务同时监听明文，也可以改用 http://${host}。` +
          `先用 curl -v ${url} 确认。${tail}`
      : `连不上 ${host}：证书可能不被信任（自签名/过期），也可能网络不通或服务没启动 —— 扩展无法跳过 TLS 校验。` +
          `先用 curl -v ${url} 确认证书与服务状态。${tail}`;
  }

  return loopback
    ? `连不上 ${host}：服务可能没启动，或端口写错了。确认它在监听，并试 curl ${url}。${tail}`
    : `连不上 ${host}：网络不通、域名解析失败，或服务没启动。试 curl ${url}。${tail}`;
}

/** `fetch` with the failure text above; AbortError stays untouched. */
async function mcpFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new Error(describeNetworkFailure(url, error));
  }
}

/** A 200 that is not what MCP speaks is almost always the wrong path. */
function notMcpEndpoint(response: Response, text: string, expected: string): string {
  const type = response.headers.get('content-type') ?? '未知类型';
  const looksHtml = /html/i.test(type) || /^\s*</.test(text);
  return (
    `这个地址看起来不是 MCP 端点：期望${expected}，实际返回了 ${type}（HTTP ${response.status}）` +
    (looksHtml ? '，内容像是网页' : '') +
    '。检查地址路径（很多服务是 …/mcp 或 …/sse），以及传输方式是否选对。' +
    (text.trim() ? `\n${text.slice(0, 200)}` : '')
  );
}

function ensureHttpUrl(url: string): string {
  const value = url.trim();
  if (!value) throw new Error('请填写 MCP 服务器地址');
  if (!/^https?:\/\//i.test(value)) throw new Error('MCP 地址必须是 http(s) 协议');
  return value;
}

// --- session --------------------------------------------------------------

export interface McpSession {
  request<T = unknown>(method: string, params?: unknown): Promise<T>;
  notify(method: string, params?: unknown): Promise<void>;
  close(): void;
}

/**
 * Streamable HTTP: state lives in the `Mcp-Session-Id` header, so every
 * message is an independent POST.
 */
function httpSession(config: McpServerConfig): McpSession {
  let sessionId: string | undefined;
  let closed = false;
  let nextId = 1;

  const post = async (payload: JsonRpcMessage): Promise<Response> => {
    const response = await mcpFetch(ensureHttpUrl(config.url), {
      method: 'POST',
      headers: {
        ...baseHeaders(config),
        ...(sessionId ? { 'mcp-session-id': sessionId, 'mcp-protocol-version': MCP_PROTOCOL_VERSION } : {}),
      },
      body: JSON.stringify(payload),
    });

    const assigned = response.headers.get('mcp-session-id');
    if (assigned) sessionId = assigned;
    if (!response.ok) throw await httpFailure(response, payload.method ?? '请求');
    return response;
  };

  const readResponse = async (response: Response, id: number): Promise<unknown> => {
    const type = response.headers.get('content-type') ?? '';
    if (type.includes('text/event-stream')) {
      for await (const event of readSse(response)) {
        const message = JSON.parse(event.data) as JsonRpcMessage;
        if (message.id !== id) continue;
        if (message.error) rpcFailure(message);
        return message.result;
      }
      throw new Error('MCP 流在返回结果前就结束了');
    }

    const text = await response.text();
    if (!text.trim()) return undefined;
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(text) as JsonRpcMessage;
    } catch {
      throw new Error(notMcpEndpoint(response, text, 'JSON-RPC 响应'));
    }
    if (message.error) rpcFailure(message);
    return message.result;
  };

  return {
    async request<T>(method: string, params?: unknown): Promise<T> {
      if (closed) throw new Error('会话已关闭');
      const id = nextId++;
      const response = await post({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
      return (await readResponse(response, id)) as T;
    },
    async notify(method: string, params?: unknown): Promise<void> {
      if (closed) return;
      const response = await post({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
      // Notifications answer 202 with an empty body; drain it either way.
      await response.text().catch(() => undefined);
    },
    close() {
      closed = true;
    },
  };
}

/**
 * Legacy HTTP+SSE: one long GET stream announces the POST endpoint, replies
 * come back over that same stream.
 */
async function sseSession(config: McpServerConfig): Promise<McpSession> {
  const controller = new AbortController();
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  let nextId = 1;
  let endpoint: string | null = null;
  let endpointReady: () => void = () => undefined;
  const endpointPromise = new Promise<void>((resolve) => {
    endpointReady = resolve;
  });

  const response = await mcpFetch(ensureHttpUrl(config.url), {
    method: 'GET',
    headers: { accept: 'text/event-stream', ...customHeaders(config) },
    signal: controller.signal,
  });
  if (!response.ok) throw await httpFailure(response, '建立 SSE 连接');

  const streamType = response.headers.get('content-type') ?? '';
  if (!streamType.includes('text/event-stream')) {
    const body = await response.text().catch(() => '');
    throw new Error(notMcpEndpoint(response, body, 'text/event-stream 流'));
  }

  const pump = (async () => {
    for await (const event of readSse(response)) {
      if (event.event === 'endpoint') {
        endpoint = new URL(event.data, ensureHttpUrl(config.url)).toString();
        endpointReady();
        continue;
      }
      if (event.event !== 'message' && event.event !== '') continue;
      let message: JsonRpcMessage;
      try {
        message = JSON.parse(event.data) as JsonRpcMessage;
      } catch {
        continue;
      }
      if (typeof message.id !== 'number') continue;
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      if (message.error) {
        const error = message.error;
        waiter.reject(new McpError(error.message, error.code, error.data));
      } else {
        waiter.resolve(message.result);
      }
    }
    for (const waiter of pending.values()) waiter.reject(new Error('MCP 连接已结束'));
    pending.clear();
  })().catch((error: unknown) => {
    const failure = error instanceof Error ? error : new Error(String(error));
    for (const waiter of pending.values()) waiter.reject(failure);
    pending.clear();
  });

  const post = async (payload: JsonRpcMessage): Promise<void> => {
    if (!endpoint) {
      throw new Error(
        'MCP 服务器没有返回消息端点（endpoint 事件）：这个地址可能不是 SSE 端点，' +
          '试一下把传输方式改成 Streamable HTTP，或确认地址以 /sse 结尾。',
      );
    }
    const sent = await mcpFetch(endpoint, {
      method: 'POST',
      headers: baseHeaders(config),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!sent.ok) throw await httpFailure(sent, '发送消息');
    await sent.text().catch(() => undefined);
  };

  return {
    async request<T>(method: string, params?: unknown): Promise<T> {
      await endpointPromise;
      const id = nextId++;
      const answer = new Promise<T>((resolve, reject) => {
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
        setTimeout(() => {
          if (!pending.delete(id)) return;
          reject(new Error(`等待 ${method} 的结果超时（${REQUEST_TIMEOUT / 1000}s）`));
        }, REQUEST_TIMEOUT);
      });
      await post({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) });
      return answer;
    },
    async notify(method: string, params?: unknown): Promise<void> {
      await endpointPromise;
      await post({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
    },
    close() {
      controller.abort();
      void pump;
      for (const waiter of pending.values()) waiter.reject(new Error('会话已关闭'));
      pending.clear();
    },
  };
}

export async function openMcpSession(config: McpServerConfig): Promise<McpSession> {
  return config.transport === 'sse' ? sseSession(config) : httpSession(config);
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what}超时（${ms / 1000}s）`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export interface McpProbeOptions {
  /** Called before each round trip, e.g. to bump a progress label. */
  onStep?: (label: string) => void;
}

/** Connect, initialize, and read every page of `tools/list`. */
export async function probeMcpServer(
  config: McpServerConfig,
  options: McpProbeOptions = {},
): Promise<McpProbeResult> {
  options.onStep?.('连接中');
  const session = await withTimeout(openMcpSession(config), REQUEST_TIMEOUT, '连接');

  try {
    options.onStep?.('握手');
    const init = await withTimeout(
      session.request<{ protocolVersion?: string; serverInfo?: McpProbeResult['serverInfo']; capabilities?: unknown }>(
        'initialize',
        {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: { name: 'aside', version: VERSION },
        },
      ),
      REQUEST_TIMEOUT,
      '初始化',
    );

    await session.notify('notifications/initialized');

    options.onStep?.('读取工具');
    const tools: McpToolInfo[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = await withTimeout(
        session.request<{ tools?: McpToolInfo[]; nextCursor?: string }>(
          'tools/list',
          cursor ? { cursor } : undefined,
        ),
        REQUEST_TIMEOUT,
        '读取工具列表',
      );

      for (const tool of result?.tools ?? []) {
        if (tool?.name) tools.push(tool);
      }
      cursor = result?.nextCursor;
      if (!cursor) break;
    }

    return {
      protocolVersion: init?.protocolVersion,
      serverInfo: init?.serverInfo ?? null,
      capabilities: init?.capabilities,
      tools,
    };
  } finally {
    session.close();
  }
}

/** One-shot `tools/call`, kept for the next step (wiring tools into the agent). */
export async function callMcpTool(
  config: McpServerConfig,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const session = await withTimeout(openMcpSession(config), REQUEST_TIMEOUT, '连接');
  try {
    await session.request('initialize', {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'aside', version: VERSION },
    });
    await session.notify('notifications/initialized');
    return await withTimeout(session.request('tools/call', { name, arguments: args }), REQUEST_TIMEOUT, '调用工具');
  } finally {
    session.close();
  }
}