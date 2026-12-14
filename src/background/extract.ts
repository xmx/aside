/**
 * Reading the page body reliably.
 *
 * The content script may not be there at all (a tab opened before the
 * extension was installed/reloaded), which used to degrade to "only the
 * title". So we inject a self-contained reader with `chrome.scripting`, and
 * only fall back to messaging the content script if injection is refused.
 */

export interface TabContent {
  url: string;
  title: string;
  selection: string;
  text: string;
  textLength: number;
  tableCount: number;
  iframeCount: number;
  source: 'injected' | 'content-script';
}

const MAX_TEXT_CHARS = 14000;

/** Runs inside the page; must not reference anything from this module. */
function readDocument(maxChars: number) {
  const root =
    (document.querySelector('article, main, [role="main"], .markdown-body, #content, .post, .entry-content') as
      | HTMLElement
      | null) ??
    document.body ??
    document.documentElement;

  let text = '';
  try {
    text = (root?.innerText ?? '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } catch {
    text = '';
  }

  return {
    url: location.href,
    title: document.title || location.hostname,
    selection: (window.getSelection()?.toString() ?? '').trim().slice(0, 4000),
    text: text.slice(0, maxChars),
    textLength: text.length,
    tableCount: document.querySelectorAll('table').length,
    iframeCount: document.querySelectorAll('iframe').length,
  };
}

export function isReadablePage(url: string | undefined): boolean {
  return /^(https?|file):/i.test(url ?? '');
}

export async function readTabContent(
  tab: chrome.tabs.Tab,
  maxChars = MAX_TEXT_CHARS,
): Promise<TabContent | null> {
  if (tab.id == null || !isReadablePage(tab.url)) return null;

  try {
    const injection = {
      target: { tabId: tab.id },
      func: readDocument,
      args: [maxChars],
    } as unknown as Parameters<typeof chrome.scripting.executeScript>[0];
    const [first] = await chrome.scripting.executeScript(injection);
    const value = first?.result as Omit<TabContent, 'source'> | undefined;
    if (value) return { ...value, source: 'injected' };
  } catch {
    // Fall through to the content script below.
  }

  try {
    const message = (await chrome.tabs.sendMessage(tab.id, { type: 'extract-page-context' })) as
      | { url?: string; title?: string; text?: string; selection?: string }
      | undefined;
    if (typeof message?.text === 'string') {
      return {
        url: message.url ?? tab.url ?? '',
        title: message.title ?? tab.title ?? '',
        selection: message.selection ?? '',
        text: message.text.slice(0, maxChars),
        textLength: message.text.length,
        tableCount: 0,
        iframeCount: 0,
        source: 'content-script',
      };
    }
  } catch {
    // Nothing left to try.
  }

  return null;
}