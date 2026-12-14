import type { ToolSpec } from '../shared/agent/prompt';
import { ensureCsvBom, isCsv } from '../shared/csv';
import { listVfs, pruneVfs, readVfs, writeVfs } from '../shared/vfs';
import { readTabContent } from './extract';
import { readHostSystem } from './host';
import { currentPageTab } from './page-tab';

export interface ToolResult {
  ok: boolean;
  /** What the model receives. Always JSON, so it can be parsed. */
  content: string;
  /** One short line for the panel's tool row. */
  summary: string;
  /** Optional picture to hand back to the model as a follow-up user turn. */
  image?: { dataUrl: string; note?: string };
}

export interface AskRequest {
  question: string;
  options: Array<{ label: string; description?: string }>;
  allowFreeText: boolean;
}

export interface ToolContext {
  signal: AbortSignal;
  /** Present when the panel is connected: asks the user and waits for a reply. */
  ask?: (request: AskRequest) => Promise<string>;
}

interface Tool {
  spec: ToolSpec;
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}

// --- helpers --------------------------------------------------------------

const MEMORY_KEY = 'memory';

function ok(data: unknown, summary: string): ToolResult {
  return { ok: true, content: JSON.stringify(data), summary };
}

function fail(message: string): ToolResult {
  return { ok: false, content: JSON.stringify({ error: message }), summary: message };
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit)}…（已截断，共 ${value.length} 字符）` : value;
}

async function activeTab(): Promise<chrome.tabs.Tab> {
  const tab = await currentPageTab();
  if (!tab?.id) throw new Error('找不到可用的网页标签页（先在普通网页上操作）');
  return tab;
}

async function targetTab(explicit: unknown): Promise<chrome.tabs.Tab> {
  if (typeof explicit === 'number') return chrome.tabs.get(explicit);
  return activeTab();
}

function scriptBlocked(url: string | undefined, error: unknown): ToolResult | null {
  const message = error instanceof Error ? error.message : String(error);
  if (/cannot access|cannot be scripted|missing host permission/i.test(message)) {
    return fail(`当前页面不允许注入脚本（${url ?? '未知地址'}），请先切换到普通网页再试。`);
  }
  return null;
}

/** Uniform shape for values returned by injected functions. */
interface InjectedResult {
  ok: boolean;
  error?: string;
  tag?: string;
  text?: string;
  value?: string;
  html?: string;
  length?: number;
}

interface ElementMatch {
  index: number;
  tag: string;
  text: string;
  attrs: Record<string, string>;
  rect: { x: number; y: number; w: number; h: number };
  visible: boolean;
}

/** Runs a self-contained function inside the tabAs isolated world. */
async function inject(tab: chrome.tabs.Tab, func: (...args: never[]) => unknown, args: unknown[]): Promise<unknown> {
  if (!tab.id) throw new Error('标签页不可用');
  try {
    const injection = {
      target: { tabId: tab.id },
      func,
      args,
    } as unknown as Parameters<typeof chrome.scripting.executeScript>[0];
    const [first] = await chrome.scripting.executeScript(injection);
    if (!first) throw new Error('脚本没有返回结果');
    return first.result;
  } catch (error) {
    const blocked = scriptBlocked(tab.url, error);
    if (blocked) throw new Error(blocked.summary);
    throw error;
  }
}

// --- injected functions (must stay self-contained) ------------------------

function collectMatches(selector: string, limit: number) {
  const nodes = Array.from(document.querySelectorAll(selector)).slice(0, limit);
  return nodes.map((node, index) => {
    const element = node as HTMLElement;
    const rect = element.getBoundingClientRect();
    const attrs: Record<string, string> = {};
    for (const name of ['id', 'class', 'name', 'type', 'placeholder', 'aria-label', 'href', 'role']) {
      const value = element.getAttribute(name);
      if (value) attrs[name] = value.slice(0, 120);
    }
    return {
      index,
      tag: element.tagName.toLowerCase(),
      text: (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160),
      attrs,
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      },
      visible: rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden',
    };
  });
}

function clickMatch(selector: string, index: number) {
  const element = document.querySelectorAll(selector)[index] as HTMLElement | undefined;
  if (!element) return { ok: false, error: `未找到第 ${index + 1} 个「${selector}」` };
  element.scrollIntoView({ block: 'center', inline: 'center' });
  element.click();
  return { ok: true, tag: element.tagName.toLowerCase(), text: (element.innerText || '').slice(0, 80) };
}

function fillMatch(selector: string, value: string, index: number) {
  const element = document.querySelectorAll(selector)[index] as HTMLElement | undefined;
  if (!element) return { ok: false, error: `未找到第 ${index + 1} 个「${selector}」` };
  const tag = element.tagName.toLowerCase();

  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const field = element as HTMLInputElement;
    const proto =
      tag === 'textarea'
        ? HTMLTextAreaElement.prototype
        : tag === 'select'
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
    // React listens for the native setter, so bypass any overridden setter.
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, tag, value: field.value };
  }

  if (element.isContentEditable) {
    element.textContent = value;
    element.dispatchEvent(new InputEvent('input', { bubbles: true }));
    return { ok: true, tag, value };
  }

  return { ok: false, error: '该元素不接受文本输入' };
}

function scrollMatch(selector: string, index: number) {
  const element = document.querySelectorAll(selector)[index] as HTMLElement | undefined;
  if (!element) return { ok: false, error: `未找到第 ${index + 1} 个「${selector}」` };
  element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  return { ok: true };
}

/** Cheap existence/visibility check used by the polling loop. */
function probeElement(selector: string, index: number) {
  const element = document.querySelectorAll(selector)[index] as HTMLElement | undefined;
  if (!element) return { found: false };

  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return {
    found: true,
    visible: rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none',
    tag: element.tagName.toLowerCase(),
    text: (element.innerText || '').slice(0, 80),
  };
}

function highlightMatch(selector: string, index: number, ms: number) {
  const element = document.querySelectorAll(selector)[index] as HTMLElement | undefined;
  if (!element) return { ok: false, error: `未找到第 ${index + 1} 个「${selector}」` };

  const previous = {
    outline: element.style.outline,
    offset: element.style.outlineOffset,
  };

  element.scrollIntoView({ block: 'center', inline: 'center' });
  element.style.outline = '4px solid #f43f5e';
  element.style.outlineOffset = '2px';

  // A steady outline is easy to miss on a busy page; blink it instead.
  // Respect users who asked for reduced motion: they keep the steady outline.
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let animation: Animation | null = null;
  if (!reduced && typeof element.animate === 'function') {
    animation = element.animate(
      [{ outlineColor: 'rgba(244, 63, 94, 1)' }, { outlineColor: 'rgba(244, 63, 94, 0.25)' }],
      {
        duration: 380,
        direction: 'alternate',
        easing: 'ease-in-out',
        iterations: Math.max(2, Math.round(ms / 380)),
      },
    );
  }

  setTimeout(() => {
    animation?.cancel();
    element.style.outline = previous.outline;
    element.style.outlineOffset = previous.offset;
  }, ms);

  return {
    ok: true,
    text: (element.innerText || '').slice(0, 80),
    durationMs: ms,
    blinking: Boolean(animation),
  };
}

function innerHtmlOf(selector: string, limit: number) {
  const element = document.querySelector(selector) as HTMLElement | null;
  if (!element) return { ok: false, error: `未找到「${selector}」` };
  const html = element.outerHTML;
  return { ok: true, html: html.length > limit ? `${html.slice(0, limit)}…` : html, length: html.length };
}

/** Compact, depth-limited DOM outline: one call instead of guessy selectors. */
function outlineTree(scope: string, limit: number) {
  const skip = new Set(['script', 'style', 'svg', 'noscript', 'link', 'meta', 'template', 'br']);
  const root = scope ? (document.querySelector(scope) as Element | null) : document.body;
  if (!root) return { ok: false, error: `未找到「${scope}」` };

  const nodes: Array<{ depth: number; path: string; text: string; children: number }> = [];
  const walk = (element: Element, depth: number) => {
    if (nodes.length >= limit || depth > 7) return;
    for (const child of Array.from(element.children)) {
      if (nodes.length >= limit) return;
      const tag = child.tagName.toLowerCase();
      if (skip.has(tag)) continue;
      const id = child.id ? `#${child.id}` : '';
      const classes = Array.from(child.classList)
        .slice(0, 2)
        .map((name) => `.${name}`)
        .join('');
      const text = ((child as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 70);
      nodes.push({ depth, path: `${tag}${id}${classes}`, text, children: child.children.length });
      walk(child, depth + 1);
    }
  };

  walk(root, 0);
  return {
    ok: true,
    title: document.title,
    elementCount: root.querySelectorAll('*').length,
    tableCount: root.querySelectorAll('table').length,
    nodes,
  };
}

/** Reads real `<table>`s into rows + ready-to-save CSV. */
function readTables(scope: string, maxRows: number) {
  const container = scope ? (document.querySelector(scope) as Element | null) : document;
  if (!container) return { ok: false, error: `未找到「${scope}」` };

  const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const tables = Array.from(container.querySelectorAll('table')).slice(0, 6);

  return {
    ok: true,
    count: tables.length,
    tables: tables.map((table, index) => {
      const rows = Array.from(table.querySelectorAll('tr'))
        .slice(0, maxRows)
        .map((row) =>
          Array.from(row.querySelectorAll('th,td')).map((cell) =>
            ((cell as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
          ),
        );
      return {
        index,
        caption: (table.caption?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
        rowCount: table.querySelectorAll('tr').length,
        colCount: rows.reduce((max, cells) => Math.max(max, cells.length), 0),
        rows,
        csv: rows.map((cells) => cells.map(quote).join(',')).join('\n'),
      };
    }),
  };
}

// --- tool registry --------------------------------------------------------

const spec = (name: string, description: string, parameters: Record<string, unknown>): ToolSpec => ({
  name,
  description,
  parameters,
});

const TOOLS: Tool[] = [
  {
    spec: spec(
      'ask_user',
      '当需求含糊、或存在几种都要用户拍板的做法时，向用户提问并暂停本轮，等用户选择或输入后继续。能给出选项就给出选项，用户也可以自己描述。',
      {
        type: 'object',
        properties: {
          question: { type: 'string', description: '要问用户的问题，一句话说清楚' },
          options: {
            type: 'array',
            description: '可选项，最多 6 个；没有明确候选就留空，让用户自己描述',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string', description: '按钮文字，尽量短' },
                description: { type: 'string', description: '一句话补充说明，可省略' },
              },
              required: ['label'],
            },
          },
          allowFreeText: { type: 'boolean', description: '是否允许用户自由输入，默认 true' },
        },
        required: ['question'],
      },
    ),
    async run(args, ctx) {
      const question = text(args.question).trim();
      if (!question) return fail('question 不能为空');
      if (!ctx.ask) return fail('当前环境不支持向用户提问');

      const raw = Array.isArray(args.options) ? args.options : [];
      const options = raw
        .map((item) => item as { label?: unknown; description?: unknown })
        .map((item) => ({
          label: text(item?.label).trim(),
          description: text(item?.description).trim() || undefined,
        }))
        .filter((item) => item.label)
        .slice(0, 6);

      try {
        const answer = await ctx.ask({
          question,
          options,
          allowFreeText: args.allowFreeText !== false,
        });
        const trimmed = answer.trim();
        return ok({ question, answer: trimmed }, trimmed ? trimmed.slice(0, 40) : '用户没有回答');
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
    },
  },

  {
    spec: spec(
      'get_host_system',
      '读取运行浏览器的这台电脑/手机的系统与 CPU 架构（如 Windows 11 + x64、macOS 15 + arm64），' +
        '用于挑对下载的安装包。返回里带 artifact 建议值（windows-x64 / macos-arm64 等）。',
      { type: 'object', properties: {} },
    ),
    async run() {
      const host = await readHostSystem();
      const summary = `${host.osLabel} · ${host.arch}`;
      return ok(host, summary);
    },
  },

  {
    spec: spec('get_current_time', '获取当前时间与日期，回答「今天/现在/最新」这类问题前先调用。', {
      type: 'object',
      properties: {},
    }),
    async run() {
      const now = new Date();
      return ok(
        {
          iso: now.toISOString(),
          local: now.toLocaleString('zh-CN', { hour12: false }),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          weekday: now.toLocaleDateString('zh-CN', { weekday: 'long' }),
          epochMs: now.getTime(),
        },
        now.toLocaleString('zh-CN', { hour12: false }),
      );
    },
  },

  {
    spec: spec('tab_list', '列出当前所有标签页（标题、地址、是否激活、所在窗口）。', {
      type: 'object',
      properties: {},
    }),
    async run() {
      const tabs = await chrome.tabs.query({});
      const items = tabs.map((tab) => ({
        tabId: tab.id,
        title: tab.title,
        url: tab.url,
        active: tab.active,
        pinned: tab.pinned,
        windowId: tab.windowId,
      }));
      return ok({ count: items.length, tabs: items }, `${items.length} 个标签页`);
    },
  },

  {
    spec: spec('tab_get_active', '获取用户当前正在看的标签页。', { type: 'object', properties: {} }),
    async run() {
      const tab = await activeTab();
      return ok({ tabId: tab.id, title: tab.title, url: tab.url }, tab.title ?? tab.url ?? '当前标签页');
    },
  },

  {
    spec: spec('tab_open', '在新标签页打开一个网址。', {
      type: 'object',
      properties: {
        url: { type: 'string', description: '完整网址，含 https://' },
        active: { type: 'boolean', description: '是否立即切换过去，默认 true' },
      },
      required: ['url'],
    }),
    async run(args) {
      const url = text(args.url).trim();
      if (!/^https?:\/\//i.test(url)) return fail('url 必须是 http(s) 地址');
      const tab = await chrome.tabs.create({ url, active: args.active !== false });
      return ok({ tabId: tab.id, url }, `已打开 ${url}`);
    },
  },

  {
    spec: spec('tab_close', '关闭一个或多个标签页。', {
      type: 'object',
      properties: {
        tabIds: { type: 'array', items: { type: 'number' }, description: '标签页 id 列表' },
      },
      required: ['tabIds'],
    }),
    async run(args) {
      const ids = Array.isArray(args.tabIds) ? args.tabIds.filter((id): id is number => typeof id === 'number') : [];
      if (ids.length === 0) return fail('tabIds 不能为空');
      await chrome.tabs.remove(ids);
      return ok({ closed: ids }, `关闭了 ${ids.length} 个标签页`);
    },
  },

  {
    spec: spec('tab_focus', '切换到指定标签页。', {
      type: 'object',
      properties: { tabId: { type: 'number' } },
      required: ['tabId'],
    }),
    async run(args) {
      const tabId = num(args.tabId, -1);
      if (tabId < 0) return fail('缺少 tabId');
      const tab = await chrome.tabs.update(tabId, { active: true });
      if (tab?.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
      return ok({ tabId, title: tab?.title }, `已切换到 ${tab?.title ?? tabId}`);
    },
  },

  {
    spec: spec('tab_extract', '读取一个标签页的标题、地址与正文纯文本（最多 8000 字）。', {
      type: 'object',
      properties: { tabId: { type: 'number', description: '不填则用当前标签页' } },
    }),
    async run(args) {
      const tab = await targetTab(args.tabId);
      const content = await readTabContent(tab);
      if (!content) {
        return fail(`读不到这个页面（${tab.url ?? '未知地址'}），浏览器不允许在这类页面注入脚本。`);
      }

      if (!content.text.trim()) {
        return ok(
          { ...content, hint: '正文为空：内容可能在 canvas/图片或 iframe 里，可以试 page_outline。' },
          '正文为空',
        );
      }

      return ok(
        content,
        `${content.textLength} 字${content.tableCount ? ` · ${content.tableCount} 个表格` : ''}`,
      );
    },
  },

  {
    spec: spec(
      'tab_screenshot',
      '截取标签页的可见区域并存成本地图片；模型支持图片时会同时看到这张截图，用来核对页面外观或操作结果。',
      {
        type: 'object',
        properties: {
          tabId: { type: 'number', description: '不填则用当前标签页' },
          quality: { type: 'number', description: 'JPEG 质量 40–90，默认 65' },
          note: { type: 'string', description: '给模型的一句话说明，可省略' },
        },
      },
    ),
    async run(args) {
      const tab = await targetTab(args.tabId);
      if (!tab.id || tab.windowId == null) return fail('标签页不可用');
      if (!/^(https?|file):/i.test(tab.url ?? '')) {
        return fail(`这类页面不能截图（${tab.url ?? '未知地址'}）`);
      }

      // captureVisibleTab reads the window's visible area, so the target must
      // be the active tab in it.
      if (!tab.active) {
        await chrome.tabs.update(tab.id, { active: true }).catch(() => undefined);
      }

      const quality = Math.min(90, Math.max(40, num(args.quality, 65)));
      let dataUrl: string;
      try {
        dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality });
      } catch (error) {
        return fail(`截图失败：${error instanceof Error ? error.message : String(error)}`);
      }

      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '');
      const path = `screenshots/${stamp}-${tab.id}.jpg`;
      await writeVfs(path, dataUrl);
      await pruneVfs('screenshots/', 10);

      const sizeKb = Math.round(dataUrl.length / 1024);
      const note = text(args.note).trim();
      return {
        ok: true,
        content: JSON.stringify({ path, sizeKb, title: tab.title, url: tab.url }),
        summary: `已截图（${sizeKb} KB）`,
        image: { dataUrl, note: note || `这是「${tab.title || tab.url}」当前可见区域的截图` },
      };
    },
  },

  {
    spec: spec('dom_query', '用 CSS 选择器查找页面元素，返回标签、文本、属性和位置。操作前先用它确认目标。', {
      type: 'object',
      properties: {
        selector: { type: 'string', description: 'CSS 选择器，例如 button.submit 或 input[name=q]' },
        limit: { type: 'number', description: '最多返回几个，默认 8' },
        tabId: { type: 'number' },
      },
      required: ['selector'],
    }),
    async run(args) {
      const selector = text(args.selector).trim();
      if (!selector) return fail('selector 不能为空');
      const tab = await targetTab(args.tabId);
      const matches = (await inject(tab, collectMatches, [selector, num(args.limit, 8)])) as ElementMatch[];
      return ok({ selector, count: matches.length, matches }, `找到 ${matches.length} 个元素`);
    },
  },

  {
    spec: spec('dom_click', '点击第一个（或第 N 个）匹配 CSS 选择器的元素。', {
      type: 'object',
      properties: {
        selector: { type: 'string' },
        index: { type: 'number', description: '从 0 开始，默认 0' },
        tabId: { type: 'number' },
      },
      required: ['selector'],
    }),
    async run(args) {
      const selector = text(args.selector).trim();
      if (!selector) return fail('selector 不能为空');
      const tab = await targetTab(args.tabId);
      const result = (await inject(tab, clickMatch, [selector, num(args.index, 0)])) as InjectedResult;
      return result.ok ? ok(result, `已点击 ${selector}`) : fail(result.error ?? '点击失败');
    },
  },

  {
    spec: spec('dom_set_value', '给输入框、文本域、下拉框或可编辑区域填值（会触发 input/change 事件，兼容 React 页面）。', {
      type: 'object',
      properties: {
        selector: { type: 'string' },
        value: { type: 'string' },
        index: { type: 'number' },
        tabId: { type: 'number' },
      },
      required: ['selector', 'value'],
    }),
    async run(args) {
      const selector = text(args.selector).trim();
      if (!selector) return fail('selector 不能为空');
      const tab = await targetTab(args.tabId);
      const result = (await inject(tab, fillMatch, [selector, text(args.value), num(args.index, 0)])) as InjectedResult;
      return result.ok ? ok(result, `已填入 ${selector}`) : fail(result.error ?? '填写失败');
    },
  },

  {
    spec: spec('dom_scroll_into_view', '把匹配的元素滚动到可见位置。', {
      type: 'object',
      properties: { selector: { type: 'string' }, index: { type: 'number' }, tabId: { type: 'number' } },
      required: ['selector'],
    }),
    async run(args) {
      const tab = await targetTab(args.tabId);
      const result = (await inject(tab, scrollMatch, [text(args.selector), num(args.index, 0)])) as InjectedResult;
      return result.ok ? ok(result, '已滚动到该元素') : fail(result.error ?? '滚动失败');
    },
  },

  {
    spec: spec('dom_wait_for', '等待某个元素出现在页面上（轮询检查），出现了再点击或填值，避免页面还没加载完就操作。', {
      type: 'object',
      properties: {
        selector: { type: 'string' },
        index: { type: 'number' },
        timeoutMs: { type: 'number', description: '最长等待毫秒，默认 5000，上限 15000' },
        requireVisible: { type: 'boolean', description: '是否要求元素可见，默认 true' },
        tabId: { type: 'number' },
      },
      required: ['selector'],
    }),
    async run(args, ctx) {
      const selector = text(args.selector).trim();
      if (!selector) return fail('selector 不能为空');

      const tab = await targetTab(args.tabId);
      const timeout = Math.min(15_000, Math.max(500, num(args.timeoutMs, 5000)));
      const needVisible = args.requireVisible !== false;
      const started = Date.now();

      for (;;) {
        const probe = (await inject(tab, probeElement, [selector, num(args.index, 0)])) as {
          found: boolean;
          visible?: boolean;
          tag?: string;
          text?: string;
        };

        if (probe.found && (!needVisible || probe.visible)) {
          const waited = Date.now() - started;
          return ok({ selector, waitedMs: waited, tag: probe.tag, text: probe.text }, `已出现（${waited}ms）`);
        }

        if (Date.now() - started >= timeout) {
          return fail(
            `等了 ${timeout}ms：${probe.found ? `「${selector}」出现了但不可见` : `「${selector}」仍未出现`}`,
          );
        }
        if (ctx.signal.aborted) return fail('已取消');

        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    },
  },

  {
    spec: spec('dom_highlight', '在页面上用闪烁的红框圈出某个元素，用来「指给用户看」。默认持续 5 秒。', {
      type: 'object',
      properties: {
        selector: { type: 'string' },
        index: { type: 'number' },
        durationMs: { type: 'number', description: '高亮持续毫秒数，默认 5000' },
        tabId: { type: 'number' },
      },
      required: ['selector'],
    }),
    async run(args) {
      const tab = await targetTab(args.tabId);
      const duration = num(args.durationMs, 5000);
      const result = (await inject(tab, highlightMatch, [
        text(args.selector),
        num(args.index, 0),
        duration,
      ])) as InjectedResult;
      return result.ok
        ? ok(result, `已高亮 ${text(args.selector)}（${Math.round(duration / 1000)} 秒）`)
        : fail(result.error ?? '高亮失败');
    },
  },

  {
    spec: spec('dom_get_html', '读取匹配元素的 outerHTML（默认截断到 4000 字符）。', {
      type: 'object',
      properties: {
        selector: { type: 'string' },
        limit: { type: 'number' },
        tabId: { type: 'number' },
      },
      required: ['selector'],
    }),
    async run(args) {
      const tab = await targetTab(args.tabId);
      const result = (await inject(tab, innerHtmlOf, [text(args.selector), num(args.limit, 4000)])) as InjectedResult;
      return result.ok
        ? ok(result, `已读取 HTML（${result.length ?? 0} 字符）`)
        : fail(result.error ?? '读取失败');
    },
  },

  {
    spec: spec(
      'page_outline',
      '一次拿到页面结构概览（标签、id/class、文本片段、子节点数）。想了解页面怎么组织时先用它，不要用 dom_query 猜选择器。',
      {
        type: 'object',
        properties: {
          scope: { type: 'string', description: '只看某个容器，CSS 选择器，可省略' },
          limit: { type: 'number', description: '最多返回几个节点，默认 120' },
          tabId: { type: 'number' },
        },
      },
    ),
    async run(args) {
      const tab = await targetTab(args.tabId);
      const result = (await inject(tab, outlineTree, [text(args.scope), num(args.limit, 120)])) as
        | { ok: true; nodes: unknown[]; elementCount: number; tableCount: number }
        | { ok: false; error: string };
      if (!result.ok) return fail(result.error);
      const tables = result.tableCount ? ` · ${result.tableCount} 个表格` : '';
      return ok(result, `${result.nodes.length} 个节点${tables}`);
    },
  },

  {
    spec: spec(
      'table_extract',
      '把页面上的表格读成行列数据，并附上可直接保存的 CSV（保存时 download 会补 UTF-8 BOM）。要导出表格时用它，别用 dom_query 逐个抓。',
      {
        type: 'object',
        properties: {
          scope: { type: 'string', description: '只在某个容器里找表格，可省略' },
          maxRows: { type: 'number', description: '每个表格最多几行，默认 60' },
          tabId: { type: 'number' },
        },
      },
    ),
    async run(args) {
      const tab = await targetTab(args.tabId);
      const result = (await inject(tab, readTables, [
        text(args.scope),
        num(args.maxRows, 60),
      ])) as { ok: true; count: number; tables: Array<{ rows: string[][] }> } | { ok: false; error: string };
      if (!result.ok) return fail(result.error);
      if (result.count === 0) {
        return fail('这个页面没有 <table>。数据可能是用 div 排的，可以先用 page_outline 看结构。');
      }
      return ok(result, `${result.count} 个表格`);
    },
  },

  {
    spec: spec('vfs_list', '列出本地保存的文件（生成的页面、笔记等）。', { type: 'object', properties: {} }),
    async run() {
      const entries = await listVfs();
      return ok({ files: entries }, `${entries.length} 个文件`);
    },
  },

  {
    spec: spec('vfs_write_file', '把文本写入本地文件，之后可以读取或作为页面打开。路径用 a/b.txt 这种形式。', {
      type: 'object',
      properties: {
        path: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['path', 'content'],
    }),
    async run(args) {
      const path = text(args.path).trim().replace(/^\/+/, '');
      if (!path) return fail('path 不能为空');
      const entry = await writeVfs(path, text(args.content));
      return ok(entry, `已保存 ${path}（${entry.size} 字符）`);
    },
  },

  {
    spec: spec('vfs_read_file', '读取本地文件内容。', {
      type: 'object',
      properties: { path: { type: 'string' } },
      required: ['path'],
    }),
    async run(args) {
      const path = text(args.path).trim();
      const content = await readVfs(path);
      if (content == null) return fail(`没有 ${path} 这个文件`);
      return ok({ path, content: truncate(content, 12000) }, `读取 ${path}`);
    },
  },

  {
    spec: spec(
      'html_playground',
      '把一段完整 HTML（可含内联 CSS/JS）渲染成一个可交互的标签页，用来做可视化报告、图表、小工具。会立刻打开给用户看。',
      {
        type: 'object',
        properties: {
          title: { type: 'string', description: '文件名，例如 report.html' },
          html: { type: 'string', description: '完整 HTML 文档' },
        },
        required: ['html'],
      },
    ),
    async run(args) {
      const html = text(args.html);
      if (!html.trim()) return fail('html 不能为空');
      const name = (text(args.title).trim() || 'page.html').replace(/[^\w.-]/g, '-');
      const id = crypto.randomUUID().slice(0, 8);
      await writeVfs(`playground/${id}-${name}`, html);
      const url = chrome.runtime.getURL(`playground/index.html?id=${id}`);
      const tab = await chrome.tabs.create({ url, active: true });
      return ok({ tabId: tab.id, url, file: `playground/${id}-${name}` }, '已打开生成页面');
    },
  },

  {
    spec: spec('memory_save', '记住一条长期有效的信息（用户偏好、项目背景、常用数据）。', {
      type: 'object',
      properties: {
        text: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['text'],
    }),
    async run(args) {
      const value = text(args.text).trim();
      if (!value) return fail('text 不能为空');
      const stored = await chrome.storage.local.get(MEMORY_KEY);
      const items = (stored[MEMORY_KEY] as unknown[] | undefined) ?? [];
      const entry = {
        id: crypto.randomUUID(),
        text: value.slice(0, 1000),
        tags: Array.isArray(args.tags) ? args.tags.slice(0, 6).map(String) : [],
        createdAt: Date.now(),
      };
      await chrome.storage.local.set({ [MEMORY_KEY]: [entry, ...items].slice(0, 200) });
      return ok(entry, '已记住');
    },
  },

  {
    spec: spec('memory_search', '在长期记忆里按关键词查找。', {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'number' },
      },
      required: ['query'],
    }),
    async run(args) {
      const query = text(args.query).trim().toLowerCase();
      const stored = await chrome.storage.local.get(MEMORY_KEY);
      const items = (stored[MEMORY_KEY] as Array<{ text: string; tags?: string[]; createdAt?: number }> | undefined) ?? [];
      const hits = items
        .filter((item) => {
          const haystack = `${item.text} ${(item.tags ?? []).join(' ')}`.toLowerCase();
          return query ? haystack.includes(query) : true;
        })
        .slice(0, num(args.limit, 5));
      return ok({ count: hits.length, items: hits }, `匹配 ${hits.length} 条记忆`);
    },
  },

  {
    spec: spec(
      'download',
      '把一个文本文件保存到浏览器下载目录（CSV、Markdown、TXT 等）。CSV 会自动加 UTF-8 BOM，' +
        '所以 content 里不要自己放 BOM 或空行，也不要给每行加引号以外的修饰。',
      {
        type: 'object',
        properties: {
          filename: { type: 'string', description: '例如 数据.csv' },
          content: { type: 'string' },
          mime: { type: 'string', description: '默认按扩展名推断，text/csv 或 text/plain;charset=utf-8' },
        },
        required: ['filename', 'content'],
      },
    ),
    async run(args) {
      const filename = text(args.filename).trim() || 'aside.txt';
      const csv = isCsv(filename) || isCsv(text(args.mime, ''));
      const mime = csv ? 'text/csv;charset=utf-8' : text(args.mime, 'text/plain;charset=utf-8');
      const content = csv ? ensureCsvBom(text(args.content)) : text(args.content);
      const dataUrl = `data:${mime},${encodeURIComponent(content)}`;
      const id = await chrome.downloads.download({ url: dataUrl, filename, saveAs: false });
      return ok({ downloadId: id, filename, bom: csv }, `已下载 ${filename}${csv ? '（UTF-8 BOM）' : ''}`);
    },
  },
];

export const TOOL_SPECS: ToolSpec[] = TOOLS.map((tool) => tool.spec);

/** Executes one model-requested tool call, never throwing. */
export async function runTool(name: string, rawArguments: string, ctx: ToolContext): Promise<ToolResult> {
  const tool = TOOLS.find((item) => item.spec.name === name);
  if (!tool) {
    const available = TOOLS.map((item) => item.spec.name).join(', ');
    return fail(`没有名为 ${name} 的工具。可用工具：${available}`);
  }

  let args: Record<string, unknown> = {};
  if (rawArguments.trim()) {
    try {
      args = JSON.parse(rawArguments) as Record<string, unknown>;
    } catch {
      return fail('工具参数不是合法 JSON');
    }
  }

  try {
    return await tool.run(args, ctx);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}