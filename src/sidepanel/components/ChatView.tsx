import { useEffect, useRef } from 'react';
import type { ChatMessage } from '../../shared/types';
import { Logo } from '../../ui/Icon';
import { MessageBubble } from './Message';

const SUGGESTIONS = [
  { label: '总结这个页面', prompt: '请总结当前页面的内容，列出 3 个关键要点。' },
  { label: '这个页面讲了什么', prompt: '这个页面主要讲了什么？用 5 句话说明。' },
  { label: '生成一条待办', prompt: '根据当前页面内容，帮我写一条可执行的待办事项，并说明下一步。' },
];

function EmptyState({ onSuggestion }: { onSuggestion: (text: string) => void }) {
  return (
    <div className="empty">
      <Logo size={40} radius={12} />
      <h1 className="empty-title">你好，我是 Aside</h1>
      <p className="empty-sub">
        我是你浏览网页时的旁白：能读你正在看的页面，帮你总结、解释、改写，也能直接动手操作页面和标签页。
      </p>
      <div className="empty-suggestions">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion.label}
            type="button"
            className="suggestion"
            onClick={() => onSuggestion(suggestion.prompt)}
          >
            <span>{suggestion.label}</span>
            <span className="suggestion-arrow" aria-hidden="true">
              ↗
            </span>
          </button>
        ))}
      </div>
      <p className="empty-hint">
        <span className="kbd">Enter</span> 发送 · <span className="kbd">Shift</span> +{' '}
        <span className="kbd">Enter</span> 换行
      </p>
    </div>
  );
}

interface ChatViewProps {
  messages: ChatMessage[];
  streaming: boolean;
  error: string | null;
  onSuggestion: (text: string) => void;
  onAnswer: (id: string, value: string) => void;
}

export function ChatView({ messages, streaming, error, onSuggestion, onAnswer }: ChatViewProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];
  const signature = last ? `${last.id}:${last.content.length}` : 'empty';

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    scroller.scrollTop = scroller.scrollHeight;
  }, [signature]);

  return (
    <div className="chat" ref={scrollerRef}>
      <div className="chat-thread">
        {messages.length === 0 ? (
          <EmptyState onSuggestion={onSuggestion} />
        ) : (
          messages.map((message) => (
            <MessageBubble key={message.id} message={message} onAnswer={onAnswer} />
          ))
        )}

        {error ? <div className="inline-error">{error}</div> : null}
        {streaming ? <span className="sr-only">正在生成回复</span> : null}
      </div>
    </div>
  );
}