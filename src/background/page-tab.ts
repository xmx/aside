/**
 * Which tab is "the page the user is looking at"?
 *
 * The panel runs in its own window now, so `tabs.query({active:true,
 * lastFocusedWindow:true})` would return the panel itself. Instead we remember
 * the last content tab the user activated and fall back to the active tab of a
 * normal browser window (never our panel window).
 */
const PANEL_PATH = 'sidepanel/index.html';

export function isPanelUrl(url: string | undefined): boolean {
  return Boolean(url && url.includes(PANEL_PATH));
}

let lastPageTabId: number | null = null;

export function rememberPageTab(tab: chrome.tabs.Tab | undefined): void {
  if (!tab || tab.id == null || isPanelUrl(tab.url)) return;
  lastPageTabId = tab.id;
}

/** Keeps `lastPageTabId` fresh. Called once when the worker starts. */
export function watchPageTabs(): void {
  chrome.tabs.onActivated.addListener(({ tabId }) => {
    void chrome.tabs
      .get(tabId)
      .then(rememberPageTab)
      .catch(() => undefined);
  });

  chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.url === undefined && change.status !== 'complete') return;
    if (isPanelUrl(tab?.url)) return;
    lastPageTabId = tabId;
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    if (lastPageTabId === tabId) lastPageTabId = null;
  });
}

/** The most plausible "user's page" tab, or undefined when there is none. */
export async function currentPageTab(): Promise<chrome.tabs.Tab | undefined> {
  if (lastPageTabId != null) {
    const tab = await chrome.tabs.get(lastPageTabId).catch(() => undefined);
    if (tab?.id != null && !isPanelUrl(tab.url)) return tab;
    lastPageTabId = null;
  }

  // Prefer the active tab of a normal browser window (never the panel's own).
  const windows = await chrome.windows.getAll({ populate: true }).catch(() => []);
  for (const win of windows) {
    if (win.type !== 'normal') continue;
    const tab = win.tabs?.find((item) => item.active && !isPanelUrl(item.url));
    if (tab?.id != null) {
      lastPageTabId = tab.id;
      return tab;
    }
  }

  // Nothing is active (focus may be on the panel window): fall back to the
  // page the user touched most recently.
  const tabs = await chrome.tabs.query({}).catch(() => []);
  const candidates = tabs.filter((tab) => tab.id != null && !isPanelUrl(tab.url));
  if (candidates.length) {
    const recent = candidates.sort(
      (a, b) => ((b as { lastAccessed?: number }).lastAccessed ?? 0) - ((a as { lastAccessed?: number }).lastAccessed ?? 0),
    )[0];
    lastPageTabId = recent.id ?? null;
    return recent;
  }

  return undefined;
}