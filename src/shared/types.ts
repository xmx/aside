/** Shared domain types used by every surface (panel, content script, worker). */

export type ThemeMode = 'system' | 'light' | 'dark';
export type ProviderId = 'openai' | 'responses';

/** How wide the panel window opens. */
export type WindowWidth = 'compact' | 'default' | 'wide';

/** How to talk to an MCP server. */
export type McpTransport = 'http' | 'sse';

/** One extra request header, sent with every MCP call. */
export interface McpHeader {
  name: string;
  value: string;
}

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  transport: McpTransport;
  /** Headers the server needs: Authorization, X-Api-Key, Cookie, ... */
  headers: McpHeader[];
  enabled: boolean;
}

export interface Settings {
  themeMode: ThemeMode;
  accent: string;
  provider: ProviderId;
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  includePageContext: boolean;
  showLauncher: boolean;
  /** Adds a "总结此页面" item to the page context menu. */
  contextMenu: boolean;
  /** Whether the current model accepts image input. */
  supportsVision: boolean;
  /** Panel window width preset. */
  widthMode: WindowWidth;
  /** Surface opacity in percent (100 = opaque). */
  glassAlpha: number;
  /** Backdrop blur in pixels (0 = off). */
  glassBlur: number;
  /** MCP servers the panel can connect to for extra tools. */
  mcpServers: McpServerConfig[];
}

/** What we know about the page the user is looking at. */
export interface PageContext {
  url: string;
  title: string;
  /** Currently selected text, empty when nothing is selected. */
  selection: string;
  /** Short description used for UI chips. */
  excerpt: string;
  /** Readable body text, already truncated. */
  text: string;
  capturedAt: number;
}

export type Role = 'user' | 'assistant';

/** A tool call requested by the model, still in its raw JSON form. */
export interface ToolCallRequest {
  id: string;
  name: string;
  arguments: string;
}

export type ToolStepStatus = 'running' | 'ok' | 'error';

/** What the panel shows above the answer: which tools ran, and how they went. */
export interface ToolStep {
  id: string;
  name: string;
  status: ToolStepStatus;
  detail?: string;
}

/** A question the model asked mid-run, answered by the user in the panel. */
export interface UserPrompt {
  id: string;
  question: string;
  options: Array<{ label: string; description?: string }>;
  allowFreeText: boolean;
  status: 'pending' | 'answered' | 'closed';
  answer?: string;
}

/** A picture the user attached, already downscaled to a data URL. */
export interface MessageImage {
  id: string;
  /** `data:image/jpeg;base64,...` — compressed, safe to store and send. */
  dataUrl: string;
  name?: string;
  width: number;
  height: number;
  /** Length of the encoded payload in bytes (approximate). */
  size: number;
}

export interface ChatMessage {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  status?: 'streaming' | 'done' | 'error';
  /** Page the message was sent from, if any. */
  contextUrl?: string;
  /** Tool activity that produced this assistant message. */
  steps?: ToolStep[];
  /** Questions the model asked while producing this message. */
  asks?: UserPrompt[];
  /** Pictures attached to a user message. */
  images?: MessageImage[];
}

export interface Session {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

/** A single turn as sent to a model provider. */
export type UserContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; dataUrl: string };

export type ChatTurn =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | UserContentPart[] }
  | { role: 'assistant'; content: string; toolCalls?: ToolCallRequest[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };