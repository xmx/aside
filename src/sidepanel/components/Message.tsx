import { useEffect, useState } from 'react';
import type { ChatMessage, MessageImage, ToolStep, UserPrompt } from '../../shared/types';
import { Spinner } from '../../ui/components';
import { Icon, Logo } from '../../ui/Icon';
import { AskCard } from './AskCard';
import { MarkdownText } from './Markdown';

interface StepGroup {
  key: string;
  name: string;
  status: ToolStep['status'];
  detail?: string;
  count: number;
}

/** Consecutive calls of the same tool collapse into one row: `dom_query ×6`. */
function groupSteps(steps: ToolStep[]): StepGroup[] {
  const groups: StepGroup[] = [];

  for (const step of steps) {
    const last = groups[groups.length - 1];
    if (last && last.name === step.name) {
      last.count += 1;
      last.key = `${last.key}|${step.id}`;
      if (step.status === 'running') last.status = 'running';
      else if (last.status !== 'running') last.status = step.status;
      last.detail = step.detail ?? last.detail;
      continue;
    }
    groups.push({ key: step.id, name: step.name, status: step.status, detail: step.detail, count: 1 });
  }

  return groups;
}

function ToolSteps({ steps }: { steps: ToolStep[] }) {
  return (
    <div className="msg-steps">
      {groupSteps(steps).map((group) => (
        <div key={group.key} className="msg-step" data-status={group.status}>
          <span className="msg-step-state" aria-hidden="true">
            {group.status === 'running' ? (
              <Spinner size={9} />
            ) : (
              <Icon name={group.status === 'ok' ? 'check' : 'close'} size={10} />
            )}
          </span>
          <span className="msg-step-name">
            {group.name}
            {group.count > 1 ? <span className="msg-step-count">×{group.count}</span> : null}
          </span>
          {group.detail ? <span className="msg-step-detail">{group.detail}</span> : null}
        </div>
      ))}
    </div>
  );
}

function ImagePreview({ image, onClose }: { image: MessageImage; onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="image-preview" role="dialog" aria-modal="true" aria-label="图片预览" onClick={onClose}>
      <img src={image.dataUrl} alt={image.name ?? '附图'} />
      <button type="button" className="image-preview-close" aria-label="关闭预览" onClick={onClose}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

function UserMessage({ message }: { message: ChatMessage }) {
  const [preview, setPreview] = useState<MessageImage | null>(null);
  const images = message.images ?? [];

  return (
    <>
      <div className="msg msg-user">
        <div className="msg-bubble" data-with-images={images.length > 0}>
          {images.length > 0 ? (
            <div className="msg-images">
              {images.map((image) => (
                <button
                  key={image.id}
                  type="button"
                  className="msg-image"
                  title={image.name ? `${image.name}（点击查看大图）` : '点击查看大图'}
                  onClick={() => setPreview(image)}
                >
                  <img src={image.dataUrl} alt={image.name ?? '附图'} />
                </button>
              ))}
            </div>
          ) : null}
          {message.content ? <div className="msg-bubble-text">{message.content}</div> : null}
        </div>
      </div>

      {preview ? <ImagePreview image={preview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}

/**
 * Shown between "message sent" and the first token. Dots alone are a weak
 * signal — especially with `prefers-reduced-motion` on, where they stand
 * still — so the label and a counting clock carry the state too.
 */
function Thinking({ toolRunning }: { toolRunning: boolean }) {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setElapsedMs(Date.now() - started), 250);
    return () => window.clearInterval(timer);
  }, []);

  const seconds = Math.floor(elapsedMs / 1000);
  // The step row above already names the running tool, so the label only has
  // to say what the model is waiting for.
  const label = toolRunning
    ? '正在等待工具结果'
    : seconds >= 15
      ? '模型响应有点慢，仍在等待'
      : '正在思考';

  return (
    <div className="thinking" role="status" aria-label={label}>
      <span className="thinking-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span className="thinking-label" aria-hidden="true">
        {label}
      </span>
      {seconds >= 2 ? (
        <span className="thinking-clock" aria-hidden="true">
          {seconds}s
        </span>
      ) : null}
    </div>
  );
}

export function MessageBubble({
  message,
  onAnswer,
}: {
  message: ChatMessage;
  onAnswer?: (id: string, value: string) => void;
}) {
  if (message.role === 'user') return <UserMessage message={message} />;

  const asks: UserPrompt[] = message.asks ?? [];
  const waitingForUser = asks.some((ask) => ask.status === 'pending');
  const runningTool = message.steps?.some((step) => step.status === 'running') ?? false;

  const empty = !message.content.trim();

  return (
    <div className="msg msg-assistant" data-status={message.status}>
      <Logo size={18} radius={6} />
      <div className="msg-body">
        {message.steps?.length ? <ToolSteps steps={message.steps} /> : null}
        {asks.length
          ? asks.map((ask) => <AskCard key={ask.id} ask={ask} onAnswer={onAnswer ?? (() => undefined)} />)
          : null}
        {empty && message.status === 'streaming' && !waitingForUser ? (
          // Remount per round so the clock restarts after each tool call.
          <Thinking key={message.steps?.length ?? 0} toolRunning={runningTool} />
        ) : null}
        {empty ? null : (
          <MarkdownText content={message.content} streaming={message.status === 'streaming'} />
        )}
      </div>
    </div>
  );
}