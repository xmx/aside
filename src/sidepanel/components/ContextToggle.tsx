import { useEffect, useState } from 'react';
import type { PageContext } from '../../shared/types';
import { Spinner } from '../../ui/components';
import { Icon } from '../../ui/Icon';

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Chrome serves the site's icon from its own cache through this virtual path,
 * so nothing is fetched from the network and no page HTML is needed.
 * Requires the `favicon` permission.
 */
function faviconOf(url: string): string | null {
  if (!/^https?:/i.test(url)) return null;
  try {
    return `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(url)}&size=32`;
  } catch {
    return null;
  }
}

/** How much of the title the second line tries to show (CSS ellipsis still caps it). */
const TITLE_CHARS = 26;

/** Titles that carry no information: treat them as "no title". */
const PLACEHOLDER_TITLES = /^(about:blank|新标签页|新建标签页|new tab|untitled)$/i;

function shortTitle(title: string, url: string, host: string): string {
  const value = title.replace(/\s+/g, ' ').trim();
  if (!value || value === url || value === host || PLACEHOLDER_TITLES.test(value)) return '';
  return value.length > TITLE_CHARS ? `${value.slice(0, TITLE_CHARS)}…` : value;
}

interface ContextToggleProps {
  pageContext: PageContext | null;
  loading: boolean;
  enabled: boolean;
  onToggle: () => void;
  onRefresh: () => void;
}

/**
 * Lives next to the composer: one click turns page context on or off for the
 * next message, without a trip to the settings view.
 *
 * Two lines: host on top (stable, tells you which site), page title below
 * (tells you which page, since the panel window has no address bar).
 */
export function ContextToggle({ pageContext, loading, enabled, onToggle, onRefresh }: ContextToggleProps) {
  const [iconFailed, setIconFailed] = useState(false);

  // A page change means a different icon (or none at all).
  useEffect(() => {
    setIconFailed(false);
  }, [pageContext?.url]);

  if (!pageContext) {
    return (
      <button
        type="button"
        className="ctx-chip is-muted"
        onClick={onRefresh}
        disabled={loading}
        title={loading ? '正在读取当前页面…' : '当前页面不可读取（浏览器内部页面不允许访问），点击重试'}
      >
        {loading ? <Spinner size={10} /> : <Icon name="refresh" size={11} />}
        <span className="ctx-chip-label">{loading ? '正在读取页面' : '页面不可读取'}</span>
      </button>
    );
  }

  const host = hostOf(pageContext.url);
  const title = shortTitle(pageContext.title, pageContext.url, host);
  const fullName = pageContext.title?.trim() || host;
  const favicon = faviconOf(pageContext.url);

  return (
    <button
      type="button"
      className="ctx-chip"
      data-on={enabled}
      aria-pressed={enabled}
      onClick={onToggle}
      title={
        enabled
          ? `已把「${fullName}」的页面内容加入上下文，点击关闭\n${pageContext.url}`
          : `点击让 Aside 读取「${fullName}」\n${pageContext.url}`
      }
    >
      {favicon && !iconFailed ? (
        <img
          className="ctx-chip-favicon"
          src={favicon}
          alt=""
          width={12}
          height={12}
          onError={() => setIconFailed(true)}
        />
      ) : (
        <Icon name="globe" size={11} />
      )}

      <span className="ctx-chip-text">
        <span className="ctx-chip-line">
          <span className="ctx-chip-label">{host}</span>
          {pageContext.selection ? (
            <span className="ctx-chip-badge">选中 {pageContext.selection.length} 字</span>
          ) : null}
        </span>
        {title ? <span className="ctx-chip-title">{title}</span> : null}
      </span>

    </button>
  );
}