import { request } from '../shared/messaging';
import { getLauncherVisible, watchLauncherVisible } from '../shared/storage';
import type { PageContext } from '../shared/types';

const HOST_ID = 'aside-launcher-host';
const MAX_TEXT_CHARS = 12000;

// --- page reading ---------------------------------------------------------

function readableRoot(): HTMLElement {
  const candidate = document.querySelector<HTMLElement>(
    'article, main, [role="main"], .markdown-body, #content, .post, .entry-content',
  );
  return candidate ?? document.body ?? document.documentElement;
}

function extractPageContext(): PageContext {
  const selection = (window.getSelection()?.toString() ?? '').trim().slice(0, 4000);
  const description =
    document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ?? '';

  let text = '';
  try {
    text = (readableRoot()?.innerText ?? '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, MAX_TEXT_CHARS);
  } catch {
    text = '';
  }

  return {
    url: location.href,
    title: document.title || location.hostname,
    selection,
    excerpt: description || text.slice(0, 200),
    text,
    capturedAt: Date.now(),
  };
}

chrome.runtime.onMessage.addListener((message: { type?: string } | undefined, _sender, sendResponse) => {
  if (message?.type === 'extract-page-context') {
    try {
      sendResponse(extractPageContext());
    } catch {
      sendResponse(null);
    }
    return true;
  }
  return false;
});

// --- floating launcher ----------------------------------------------------

const LAUNCHER_CSS = `
:host { all: initial; }
.wrap {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 2147483647;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  font-family: -apple-system, "Segoe UI", system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
}
.wrap[hidden] { display: none; }
.orb {
  appearance: none;
  -webkit-appearance: none;
  margin: 0;
  padding: 0;
  width: 44px;
  height: 44px;
  border-radius: 14px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  display: grid;
  place-items: center;
  background: linear-gradient(180deg, #7d7ff6 0%, #4c49c8 100%);
  box-shadow: 0 10px 28px -8px rgba(60, 56, 200, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.18);
  cursor: pointer;
  opacity: 0.86;
  transition: transform 160ms cubic-bezier(0.2, 0.6, 0.2, 1), opacity 160ms ease, box-shadow 160ms ease;
}
.orb:hover { opacity: 1; transform: translateY(-1px) scale(1.04); box-shadow: 0 14px 32px -8px rgba(60, 56, 200, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.24); }
.orb:active { transform: translateY(0) scale(0.97); }
.orb:focus-visible { outline: 2px solid rgba(125, 127, 246, 0.85); outline-offset: 2px; }
.tip {
  position: absolute;
  right: 54px;
  white-space: nowrap;
  padding: 5px 9px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.4;
  color: #f7f8f8;
  background: rgba(16, 17, 20, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 8px 20px -8px rgba(0, 0, 0, 0.6);
  opacity: 0;
  transform: translateX(4px);
  pointer-events: none;
  transition: opacity 140ms ease, transform 140ms ease;
}
.wrap:hover .tip { opacity: 1; transform: translateX(0); }
@media (prefers-reduced-motion: reduce) {
  .orb, .tip { transition: none; }
}
@media print {
  .wrap { display: none !important; }
}
`;

function mountLauncher(): void {
  if (window.top !== window.self) return;
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement('div');
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = LAUNCHER_CSS;

  const wrap = document.createElement('div');
  wrap.className = 'wrap';
  wrap.innerHTML = `
    <div class="tip" part="tip">打开 Aside · Alt+Shift+E</div>
    <button class="orb" type="button" aria-label="打开 Aside 助手" title="打开 Aside 助手">
      <svg width="19" height="19" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M8 1.6c.55 3.05 2.8 5.3 5.85 5.85C10.8 8 8.55 10.25 8 13.3 7.45 10.25 5.2 8 2.15 7.45 5.2 6.9 7.45 4.65 8 1.6Z" fill="#fff"/>
      </svg>
    </button>
  `;

  const button = wrap.querySelector<HTMLButtonElement>('.orb');
  button?.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    void request({ type: 'panel.open' }).catch((error: unknown) => {
      console.warn('[aside] 无法打开窗口', error);
    });
  });

  root.append(style, wrap);
  document.documentElement.appendChild(host);

  const syncVisibility = (visible: boolean) => {
    wrap.hidden = !visible;
  };
  void getLauncherVisible().then(syncVisibility);
  watchLauncherVisible(syncVisibility);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mountLauncher, { once: true });
} else {
  mountLauncher();
}