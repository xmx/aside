/** Opens a link outside the panel window; the panel itself must never navigate. */
export function openExternal(url: string): void {
  const api = (globalThis as { chrome?: typeof chrome }).chrome;
  if (api?.tabs?.create) {
    void api.tabs.create({ url });
    return;
  }
  window.open(url, '_blank', 'noopener');
}