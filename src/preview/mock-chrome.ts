/**
 * A tiny fake `chrome` API so the side panel can be developed and reviewed in
 * a normal browser tab (`npm run preview`). Nothing here ships in the
 * extension: the preview bundle is written to ./.preview.
 */
import { buildTurns } from '../shared/agent/prompt';
import { BUILD_ID } from '../shared/build';
import type { AgentCancel, AgentRun } from '../shared/messaging';
import { getSettings } from '../shared/storage';
import type { PageContext, Session } from '../shared/types';
import { streamPreviewReply } from './demo-agent';

/** `?tools` fakes one tool call so the panelAs tool rows can be reviewed. */
const demoTools = new URLSearchParams(location.search).has('tools');

const store = new Map<string, unknown>();
type StorageListener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void;
const storageListeners = new Set<StorageListener>();

function emit(key: string, oldValue: unknown, newValue: unknown) {
  for (const listener of storageListeners) listener({ [key]: { oldValue, newValue } }, 'local');
}

const params = new URLSearchParams(location.search);

const demoContext: PageContext = {
  url: 'https://linear.app/blog/designing-agents-that-feel-native',
  title: 'Designing agents that feel native — Linear Blog',
  selection: '',
  excerpt: 'How we design agent surfaces that belong in the product.',
  text: 'Agents should feel like a part of the product, not a chat box bolted onto it. '.repeat(40),
  capturedAt: Date.now(),
};

function seedDemoSession() {
  const now = Date.now();
  const session: Session = {
    id: 'demo-session',
    title: '总结这个页面',
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: 'demo-user',
        role: 'user',
        content: '总结这个页面，并告诉我有哪些设计原则值得借鉴。',
        createdAt: now,
        status: 'done',
        contextUrl: demoContext.url,
      },
      {
        id: 'demo-assistant',
        role: 'assistant',
        content:
          '这篇文章讲的是如何让 Agent 界面像产品的一部分，而不是外挂的聊天框。\n\n' +
          '**三个值得借鉴的原则**\n' +
          '1. 界面要贴着内容走：入口放在用户正在工作的位置，而不是另一个标签页。\n' +
          '2. 状态要可见：思考、执行、完成三个阶段都有明确的反馈。\n' +
          '3. 语言要克制：默认一句话说清楚，需要时再展开细节。\n\n' +
          '如果你要做自己的 Agent 面板，可以从「读页面 → 给建议 → 一键执行」这条最短路径开始。',
        createdAt: now + 1,
        status: 'done',
        contextUrl: demoContext.url,
      },
    ],
  };

  // Two older conversations so the drawer has something to show.
  const older: Session[] = [
    {
      id: 'demo-session-2',
      title: '把监控检查数据导出成表格',
      createdAt: now - 3 * 60 * 60 * 1000,
      updatedAt: now - 2 * 60 * 60 * 1000,
      messages: [
        { id: 'd2-u', role: 'user', content: '把监控检查数据导出一份表格', createdAt: now, status: 'done' },
        { id: 'd2-a', role: 'assistant', content: '已导出 `监控检查.csv`。', createdAt: now, status: 'done' },
      ],
    },
    {
      id: 'demo-session-3',
      title: 'These tabs can be grouped',
      createdAt: now - 26 * 60 * 60 * 1000,
      updatedAt: now - 25 * 60 * 60 * 1000,
      messages: [
        { id: 'd3-u', role: 'user', content: '帮我整理一下标签页', createdAt: now, status: 'done' },
      ],
    },
  ];

  store.set('sessions', [session, ...older]);
  store.set('activeSessionId', session.id);
}

// `?demo` also seeds a plausible model config so the setup banner stays hidden.
// The Base URL points at the preview serverAs own /mock/v1/models stand-in,
// which means the model picker can be exercised for real.
if (params.has('demo')) {
  seedDemoSession();
  store.set('settings', {
    ...(store.get('settings') as object),
    provider: 'openai',
    baseUrl: `${location.origin}/mock/v1`,
    apiKey: 'sk-preview',
    model: 'gpt-4o-mini',
  });
}

// `?models=fail` points the picker at a path the preview server 404s.
if (params.get('models') === 'fail') {
  store.set('settings', { ...(store.get('settings') as object), baseUrl: `${location.origin}/mock/missing/v1` });
}

const forcedTheme = params.get('theme');
if (forcedTheme === 'light' || forcedTheme === 'dark') {
  store.set('settings', { ...(store.get('settings') as object), themeMode: forcedTheme });
}

if (params.get('ctx') === 'off') {
  store.set('settings', { ...(store.get('settings') as object), includePageContext: false });
}

// `?setup` blanks the model config to review the "not configured" state.
if (params.has('setup')) {
  store.set('settings', { ...(store.get('settings') as object), baseUrl: '', apiKey: '', model: '' });
}

interface PortLike {
  name: string;
  postMessage: (message: unknown) => void;
  disconnect: () => void;
  onMessage: { addListener: (listener: (message: unknown) => void) => void; removeListener: (listener: (message: unknown) => void) => void };
  onDisconnect: { addListener: (listener: () => void) => void; removeListener: (listener: () => void) => void };
}

function createPort(): PortLike {
  const messageListeners = new Set<(message: unknown) => void>();
  const disconnectListeners = new Set<() => void>();
  let controller: AbortController | null = null;

  const emitMessage = (message: unknown) => {
    for (const listener of messageListeners) listener(message);
  };

  return {
    name: 'aside.agent',
    postMessage: (message) => {
      const request = message as AgentRun | AgentCancel;
      if (request?.type === 'cancel') {
        controller?.abort();
        return;
      }
      if (request?.type !== 'run') return;

      controller = new AbortController();
      const signal = controller.signal;

      void (async () => {
        const settings = await getSettings();
        const pageContext = request.pageContext ?? null;
        try {
          const turns = buildTurns(request.messages, settings, pageContext);
          if (demoTools) {
            emitMessage({ type: 'tool', id: 'demo-tool', name: 'tab_list', status: 'start' });
            await new Promise((resolve) => setTimeout(resolve, 500));
            emitMessage({ type: 'tool', id: 'demo-tool', name: 'tab_list', status: 'ok', detail: '8 个标签页' });
          }
          for await (const part of streamPreviewReply({ turns, pageContext, signal })) {
            if (part.type === 'text') emitMessage({ type: 'delta', text: part.text });
          }
          emitMessage({ type: 'done', cancelled: false });
        } catch {
          emitMessage({ type: 'done', cancelled: true });
        }
      })();
    },
    disconnect: () => {
      controller?.abort();
      for (const listener of disconnectListeners) listener();
    },
    onMessage: {
      addListener: (listener) => messageListeners.add(listener),
      removeListener: (listener) => messageListeners.delete(listener),
    },
    onDisconnect: {
      addListener: (listener) => disconnectListeners.add(listener),
      removeListener: (listener) => disconnectListeners.delete(listener),
    },
  };
}

const fakeChrome = {
  storage: {
    local: {
      async get(keys: string | string[] | Record<string, unknown> | null) {
        if (keys == null) return Object.fromEntries(store);
        const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
        return Object.fromEntries(list.filter((key) => store.has(key)).map((key) => [key, store.get(key)]));
      },
      async set(items: Record<string, unknown>) {
        for (const [key, value] of Object.entries(items)) {
          const oldValue = store.get(key);
          store.set(key, value);
          emit(key, oldValue, value);
        }
      },
      async remove(keys: string | string[]) {
        for (const key of typeof keys === 'string' ? [keys] : keys) {
          const oldValue = store.get(key);
          store.delete(key);
          emit(key, oldValue, undefined);
        }
      },
    },
    onChanged: {
      addListener: (listener: StorageListener) => storageListeners.add(listener),
      removeListener: (listener: StorageListener) => storageListeners.delete(listener),
    },
  },
  tabs: {
    async query() {
      return [{ id: 1, url: demoContext.url, title: demoContext.title }];
    },
    async get() {
      return { id: 1, url: demoContext.url, title: demoContext.title };
    },
    onActivated: { addListener: () => {}, removeListener: () => {} },
    onUpdated: { addListener: () => {}, removeListener: () => {} },
  },
  runtime: {
    async sendMessage(message: { type?: string }) {
      if (message?.type === 'ping') {
        // `?stale` pretends the service worker was never rebuilt.
        return { ok: true, data: { build: params.has('stale') ? 'stale-worker' : BUILD_ID } };
      }
      if (message?.type === 'page.context') return { ok: true, data: demoContext };
      return { ok: true, data: true };
    },
    connect: () => createPort(),
    getURL: (path: string) => path,
  },
  windows: {
    async getCurrent() {
      return { id: 1 };
    },
    async create() {},
  },
};

(globalThis as unknown as { chrome: unknown }).chrome = fakeChrome;

export {};