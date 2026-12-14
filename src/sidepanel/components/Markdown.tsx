import { memo, useDeferredValue, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { openExternal } from '../links';

/** Code block with a hover copy button; `rehype-highlight` supplies the colors. */
function CodeBlock({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');

  const copy = async () => {
    const text = ref.current?.innerText ?? '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setState('done');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 1200);
  };

  return (
    <div className="md-code">
      <button
        type="button"
        className="md-copy"
        data-state={state}
        onClick={() => void copy()}
        aria-label="复制代码"
      >
        {state === 'done' ? '已复制' : state === 'failed' ? '复制失败' : '复制'}
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  );
}

export const MarkdownContent = memo(function MarkdownContent({ content }: { content: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              rel="noreferrer noopener"
              onClick={(event) => {
                // A plain link would navigate the panel window away.
                event.preventDefault();
                if (href) openExternal(href);
              }}
            >
              {children}
            </a>
          ),
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          table: ({ children }) => (
            <div className="md-table-wrap">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});

/**
 * While streaming, the deferred value lets React skip intermediate parses so
 * typing stays smooth; once the answer settles it renders exactly once more.
 */
export function MarkdownText({ content, streaming }: { content: string; streaming?: boolean }) {
  const deferred = useDeferredValue(content);
  return <MarkdownContent content={streaming ? deferred : content} />;
}