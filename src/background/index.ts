import { buildTurns, resolveProvider, type ProviderRequest } from '../shared/agent';
import { describeAIError } from '../shared/agent/errors';
import { BUILD_ID } from '../shared/build';
import {
  AGENT_PORT,
  type AgentEvent,
  type AgentInbound,
  type AgentRun,
  type RuntimeRequest,
} from '../shared/messaging';
import { getSettings, setPendingPrompt, STORAGE_KEYS } from '../shared/storage';
import { WINDOW_SIZES } from '../shared/window';
import type { PageContext, Result, ToolCallRequest } from '../shared/types';
import { isReadablePage, readTabContent } from './extract';
import { callMcpBinding, loadMcpBindings } from './mcp-tools';
import { currentPageTab, isPanelUrl, watchPageTabs } from './page-tab';
import { runTool, TOOL_SPECS, type AskRequest } from './tools';

const PANEL_PATH = 'sidepanel/index.html';

// --- window plumbing ------------------------------------------------------

/** Reuses an already-open Aside window instead of stacking duplicates. */
async function findPanelWindow(): Promise<number | null> {
  const windows = await chrome.windows.getAll({ populate: true }).catch(() => []);
  for (const win of windows) {
    // Only our own popup counts; a panel page opened as a tab must not be
    // mistaken for it.
    if (win.type !== 'popup') continue;
    if (win.tabs?.some((tab) => isPanelUrl(tab.url))) return win.id ?? null;
  }
  return null;
}

async function openPanel(): Promise<void> {
  const existing = await findPanelWindow();
  if (existing != null) {
    await chrome.windows.update(existing, { focused: true, state: 'normal' });
    return;
  }

  const settings = await getSettings();
  const size = WINDOW_SIZES[settings.widthMode] ?? WINDOW_SIZES.default;

  await chrome.windows.create({
    url: chrome.runtime.getURL(PANEL_PATH),
    type: 'popup',
    width: size.width,
    height: size.height,
  });
}

// --- page context ---------------------------------------------------------

async function getPageContext(tabId?: number): Promise<PageContext | null> {
  const tab = tabId != null ? await chrome.tabs.get(tabId).catch(() => undefined) : await currentPageTab();
  if (!tab?.id) return null;

  const url = tab.url ?? '';
  if (!isReadablePage(url)) return null;

  const content = await readTabContent(tab);
  if (!content) {
    // Restricted page (chrome:// etc.) or injection refused: keep what the tab
    // itself knows so the chip still shows a title.
    return {
      url,
      title: tab.title ?? url,
      selection: '',
      excerpt: '',
      text: '',
      capturedAt: Date.now(),
    };
  }

  return {
    url: content.url || url,
    title: content.title || tab.title || url,
    selection: content.selection,
    excerpt: content.text.slice(0, 200),
    text: content.text,
    capturedAt: Date.now(),
  };
}

// --- keeping the worker alive while streaming -----------------------------

let activeStreams = 0;
let keepAliveTimer: ReturnType<typeof setInterval> | null = null;

function refreshKeepAlive(): void {
  if (activeStreams > 0 && !keepAliveTimer) {
    keepAliveTimer = setInterval(() => {
      // Any extension API call resets the service worker idle timer.
      void chrome.runtime.getPlatformInfo();
    }, 20_000);
  } else if (activeStreams <= 0 && keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
}

// --- agent run: stream, execute tools, feed results back ----------------

const MAX_TOOL_STEPS = 12;
/** How long a pending question waits for the user. */
const ASK_TIMEOUT = 5 * 60_000;

const DUPLICATE_CALL = JSON.stringify({
  error: '这个调用刚刚已经执行过，结果相同。请换一种做法，或直接回答用户。',
});

async function runAgent(
  run: AgentRun,
  signal: AbortSignal,
  post: (event: AgentEvent) => void,
  ask: (request: AskRequest) => Promise<string>,
): Promise<void> {
  const settings = await getSettings();
  const provider = resolveProvider(settings.provider);
  const turns = buildTurns(run.messages, settings, run.pageContext);

  // MCP tools are discovered once per run (cached for a few minutes) and
  // exposed to the model as `mcp__<server>__<tool>`.
  const mcpBindings = await loadMcpBindings(settings.mcpServers ?? []);
  const mcpByWire = new Map(mcpBindings.map((binding) => [binding.wire, binding]));
  const tools = [...TOOL_SPECS, ...mcpBindings.map((binding) => binding.tool)];

  // Refuse identical repeats instead of re-running them: that is the usual way
  // a model burns through its step budget.
  const seen = new Set<string>();

  for (let step = 0; step < MAX_TOOL_STEPS; step += 1) {
    let assistantText = '';
    const calls: ToolCallRequest[] = [];

    const request: ProviderRequest = {
      turns,
      settings,
      pageContext: run.pageContext,
      signal,
      tools,
    };

    for await (const part of provider.stream(request)) {
      if (part.type === 'text') {
        assistantText += part.text;
        post({ type: 'delta', text: part.text });
        continue;
      }
      calls.push({ id: part.id, name: part.name, arguments: part.arguments });
    }

    if (calls.length === 0) return;

    // The assistant turn carrying the calls must be part of the next request.
    turns.push({ role: 'assistant', content: assistantText, toolCalls: calls });

    let allDuplicates = true;

    for (const call of calls) {
      if (signal.aborted) return;

      const signature = `${call.name}:${call.arguments}`;
      const duplicate = seen.has(signature);
      seen.add(signature);
      if (!duplicate) allDuplicates = false;

      const binding = mcpByWire.get(call.name);
      const label = binding ? `${binding.serverName} · ${binding.toolName}` : call.name;

      post({ type: 'tool', id: call.id, name: label, status: 'start' });
      const result = duplicate
        ? { ok: false, content: DUPLICATE_CALL, summary: '重复调用，已跳过' }
        : binding
          ? await callMcpBinding(binding, call.arguments)
          : await runTool(call.name, call.arguments, { signal, ask });

      post({
        type: 'tool',
        id: call.id,
        name: label,
        status: result.ok ? 'ok' : 'error',
        detail: result.summary,
      });
      turns.push({ role: 'tool', toolCallId: call.id, name: call.name, content: result.content });

      // A screenshot can only reach the model as an image part in a user turn:
      // tool results are text-only in both protocols.
      const picture = (result as { image?: { dataUrl: string; note?: string } }).image;
      if (picture && settings.supportsVision) {
        turns.push({
          role: 'user',
          content: [
            { type: 'text', text: picture.note ?? '（下面是刚才工具生成的图片）' },
            { type: 'image', dataUrl: picture.dataUrl },
          ],
        });
      }
    }

    // A round that only repeats itself means the model is stuck: stop burning
    // steps and let the wrap-up request below produce an answer.
    if (allDuplicates) break;
  }

  // Out of budget: force a final answer with tools switched off, so the user
  // always ends up with a summary instead of a dead end.
  turns.push({
    role: 'user',
    content:
      '（系统提示：工具调用次数已达上限。请不要再请求工具，直接基于上面已经获得的信息回答我。）',
  });

  for await (const part of provider.stream({
    turns,
    settings,
    pageContext: run.pageContext,
    signal,
    tools: [],
  })) {
    if (part.type === 'text') post({ type: 'delta', text: part.text });
  }
}

// --- agent port -----------------------------------------------------------

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== AGENT_PORT) return;

  const controller = new AbortController();
  let running = false;
  let holding = false;
  let closed = false;

  const post = (event: AgentEvent) => {
    if (closed) return;
    try {
      port.postMessage(event);
    } catch {
      closed = true;
    }
  };

  // Questions wait for a reply on this port; aborting the run rejects them.
  const pendingAsks = new Map<string, (answer: string) => void>();

  const ask = (request: AskRequest): Promise<string> => {
    const id = `ask_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

    return new Promise<string>((resolve, reject) => {
      pendingAsks.set(id, resolve);
      post({ type: 'ask', id, ...request });

      const cleanup = () => {
        pendingAsks.delete(id);
        clearTimeout(timer);
        controller.signal.removeEventListener('abort', onAbort);
      };

      const onAbort = () => {
        cleanup();
        reject(new Error('会话已结束，没有收到回答'));
      };

      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('等待回答超时（5 分钟）'));
      }, ASK_TIMEOUT);

      if (controller.signal.aborted) {
        onAbort();
        return;
      }
      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
  };

  const acquire = () => {
    if (holding) return;
    holding = true;
    activeStreams += 1;
    refreshKeepAlive();
  };

  const release = () => {
    if (!holding) return;
    holding = false;
    activeStreams = Math.max(0, activeStreams - 1);
    refreshKeepAlive();
  };

  port.onDisconnect.addListener(() => {
    closed = true;
    controller.abort();
    release();
  });

  port.onMessage.addListener((message: AgentInbound) => {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'cancel') {
      controller.abort();
      return;
    }
    if (message.type === 'answer') {
      const resolve = pendingAsks.get(message.id);
      if (resolve) {
        pendingAsks.delete(message.id);
        resolve(message.answer);
      }
      return;
    }
    if (message.type !== 'run' || running) return;

    void (async () => {
      running = true;
      acquire();
      try {
        await runAgent(message as AgentRun, controller.signal, post, ask);
        post({ type: 'done', cancelled: controller.signal.aborted });
      } catch (error) {
        if (controller.signal.aborted) {
          post({ type: 'done', cancelled: true });
        } else {
          post({ type: 'error', error: describeAIError(error) });
        }
      } finally {
        running = false;
        release();
      }
    })();
  });
});

// --- lifecycle, menus, commands ------------------------------------------

watchPageTabs();

/**
 * Content scripts read `launcherVisible` instead of the whole settings blob,
 * so the API key never reaches a page's process. Keep the mirror in sync.
 */
async function syncLauncherMirror(): Promise<void> {
  const settings = await getSettings();
  const stored = await chrome.storage.local.get(STORAGE_KEYS.launcherVisible);
  if (stored[STORAGE_KEYS.launcherVisible] !== settings.showLauncher) {
    await chrome.storage.local.set({ [STORAGE_KEYS.launcherVisible]: settings.showLauncher });
  }
}

void syncLauncherMirror();

/**
 * The page context menu is opt-in. `removeAll` first so a toggle off (or a
 * changed label) never leaves a stale item behind.
 */
async function syncContextMenu(): Promise<void> {
  const settings = await getSettings();
  await new Promise<void>((resolve) => chrome.contextMenus.removeAll(() => resolve()));

  if (!settings.contextMenu) return;

  chrome.contextMenus.create(
    {
      id: 'aside-summarize',
      title: '总结此页面',
      contexts: ['page'],
    },
    () => {
      if (chrome.runtime.lastError) {
        console.error('[aside] 创建右键菜单失败:', chrome.runtime.lastError.message);
      }
    },
  );
}

void syncContextMenu();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[STORAGE_KEYS.settings]) return;
  void syncContextMenu();
});

chrome.action.onClicked.addListener(() => {
  void openPanel();
});

chrome.runtime.onInstalled.addListener(() => {
  void syncLauncherMirror();
  void syncContextMenu();
});

chrome.runtime.onStartup.addListener(() => {
  void syncContextMenu();
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId !== 'aside-summarize') return;
  void setPendingPrompt('请总结当前页面，并列出 3 个关键要点。').then(() => openPanel());
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-panel') void openPanel();
});

// --- runtime messages -----------------------------------------------------

async function handleRuntimeRequest(message: RuntimeRequest, _sender: chrome.runtime.MessageSender): Promise<unknown> {
  switch (message.type) {
    case 'panel.open':
      await openPanel();
      return true;
    case 'page.context':
      return getPageContext(message.tabId);
    case 'ping':
      return { build: BUILD_ID };
    case 'prompt.dispatch':
      await setPendingPrompt(message.prompt);
      await openPanel();
      return true;
    default:
      // Reaching this means the page runs newer code than this worker, which
      // happens when the extension was not reloaded after a rebuild.
      throw new Error(`未知请求：${(message as { type: string }).type}（后台脚本可能还是旧版本）`);
  }
}

chrome.runtime.onMessage.addListener((message: RuntimeRequest, sender, sendResponse) => {
  if (!message || typeof message !== 'object' || typeof message.type !== 'string') return false;

  handleRuntimeRequest(message, sender)
    .then((data) => sendResponse({ ok: true, data } satisfies Result<unknown>))
    .catch((error: unknown) =>
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      } satisfies Result<never>),
    );

  return true;
});