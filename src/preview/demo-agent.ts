/**
 * Preview-only stand-in for a model so the panel can be clicked through
 * without credentials. This file is bundled into the preview page
 * (`./.preview`) only — it never ends up in the extension.
 */
import type { StreamPart } from '../shared/agent/prompt';
import type { ChatTurn, PageContext } from '../shared/types';

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function composeReply(turns: ChatTurn[], pageContext: PageContext | null): string {
  const last = [...turns].reverse().find((turn) => turn.role === 'user');
  const raw = last && typeof last.content === 'string' ? last.content : '';
  const question = raw.trim();
  const head = question ? `你问的是「${question.slice(0, 60)}${question.length > 60 ? '…' : ''}」。\n\n` : '';
  const page = pageContext
    ? `我读到了当前页面「${pageContext.title || pageContext.url}」，正文约 ${pageContext.text.length} 字。\n`
    : `当前没有页面上下文，只基于对话回答。\n`;

  return (
    head +
    page +
    '\n（这是预览页的假回复，用来检查排版与流式渲染；真实扩展里走配置的模型接口。）'
  );
}

export async function* streamPreviewReply(request: {
  turns: ChatTurn[];
  pageContext: PageContext | null;
  signal: AbortSignal;
}): AsyncGenerator<StreamPart, void, unknown> {
  const reply = composeReply(request.turns, request.pageContext);
  for (let index = 0; index < reply.length; index += 2) {
    await sleep(14, request.signal);
    yield { type: 'text', text: reply.slice(index, index + 2) };
  }
}