import { useEffect, useRef, useState } from 'react';
import type { MessageImage, PageContext } from '../../shared/types';
import { Spinner } from '../../ui/components';
import { Icon } from '../../ui/Icon';
import { formatImageSize, prepareImage } from '../image';
import { ContextToggle } from './ContextToggle';

interface ComposerProps {
  streaming: boolean;
  context: PageContext | null;
  contextLoading: boolean;
  includeContext: boolean;
  onToggleContext: () => void;
  onRefreshContext: () => void;
  /** Non-null while the model setup is incomplete; send is blocked. */
  setupIssue: string | null;
  onOpenSettings: () => void;
  /** Shown only when the configured model accepts images. */
  visionEnabled: boolean;
  onSend: (text: string, images: MessageImage[]) => void;
  onStop: () => void;
}

const MAX_HEIGHT = 220;
const MAX_IMAGES = 3;

export function Composer({
  streaming,
  context,
  contextLoading,
  includeContext,
  onToggleContext,
  onRefreshContext,
  setupIssue,
  onOpenSettings,
  visionEnabled,
  onSend,
  onStop,
}: ComposerProps) {
  const [value, setValue] = useState('');
  const [images, setImages] = useState<MessageImage[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [hint, setHint] = useState<string | null>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  // Transient hints clear themselves so the composer never accumulates noise.
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(null), 3200);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const addFiles = async (files: FileList | File[]) => {
    const picked = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (picked.length === 0) return;

    if (!visionEnabled) {
      setHint('当前模型没有开启「图片输入」，先到设置里打开');
      return;
    }

    const room = MAX_IMAGES - images.length;
    if (room <= 0) {
      setHint(`每条消息最多 ${MAX_IMAGES} 张图片`);
      return;
    }

    setPreparing(true);
    try {
      const prepared: MessageImage[] = [];
      for (const file of picked.slice(0, room)) {
        prepared.push(await prepareImage(file));
      }
      if (picked.length > room) setHint(`只添加了前 ${room} 张，每条消息最多 ${MAX_IMAGES} 张`);
      setImages((previous) => [...previous, ...prepared]);
    } catch (error) {
      setHint(error instanceof Error ? error.message : '这张图片读不出来');
    } finally {
      setPreparing(false);
    }
  };

  const removeImage = (id: string) => setImages((previous) => previous.filter((image) => image.id !== id));

  const submit = () => {
    if (streaming || preparing) return;
    const text = value.trim();
    // Sending without a configured model would only produce an API error,
    // so take the shortcut to the settings form instead.
    if (setupIssue) {
      if (text) onOpenSettings();
      return;
    }
    if (!text && images.length === 0) return;

    const outgoing = images;
    setValue('');
    setImages([]);
    onSend(text, outgoing);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const usingContext = includeContext && Boolean(context);
  const canSend = Boolean(value.trim() || images.length) && !setupIssue;
  // With the picker hidden, the placeholder is the only place that tells
  // people pictures can be pasted.
  const placeholder =
    visionEnabled && images.length === 0
      ? `${usingContext ? '问问这一页的内容…' : '问我任何问题…'}（可粘贴图片）`
      : usingContext
        ? '问问这一页的内容…'
        : '问我任何问题…';

  return (
    <div className="composer">
      {setupIssue ? (
        <div className="setup-bar" role="status">
          <span className="setup-bar-dot" aria-hidden="true" />
          <span className="setup-bar-text" title={setupIssue}>
            {setupIssue}
          </span>
          <button type="button" className="setup-bar-action" onClick={onOpenSettings}>
            去设置
          </button>
        </div>
      ) : null}

      {hint ? <div className="composer-hint">{hint}</div> : null}

      <div
        className="composer-shell"
        data-dragging={dragging}
        onDragOver={(event) => {
          if (!Array.from(event.dataTransfer.types).includes('Files')) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void addFiles(event.dataTransfer.files);
        }}
      >
        <textarea
          ref={inputRef}
          className="composer-input"
          rows={1}
          value={value}
          placeholder={placeholder}
          title={visionEnabled ? '可以直接粘贴或拖入图片' : undefined}
          onChange={(event) => setValue(event.target.value)}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
            if (files.length === 0) return;
            event.preventDefault();
            void addFiles(files);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
        />

        <div className="composer-bar">
          <div className="composer-bar-left">
            <ContextToggle
              pageContext={context}
              loading={contextLoading}
              enabled={includeContext}
              onToggle={onToggleContext}
              onRefresh={onRefreshContext}
            />

            {images.length > 0 || preparing ? (
              <div className="composer-attachments">
                {images.map((image) => (
                  <div
                    key={image.id}
                    className="attachment"
                    title={`${image.name ?? '图片'} · ${formatImageSize(image.size)}`}
                  >
                    <img src={image.dataUrl} alt={image.name ?? '附图'} />
                    <button
                      type="button"
                      className="attachment-remove"
                      aria-label="移除这张图片"
                      onClick={() => removeImage(image.id)}
                    >
                      <Icon name="close" size={8} />
                    </button>
                  </div>
                ))}
                {preparing ? (
                  <div className="attachment is-loading">
                    <Spinner size={10} />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {streaming ? (
            <button
              type="button"
              className="send-btn is-stop"
              onClick={onStop}
              aria-label="停止生成"
              title="停止生成"
            >
              <Icon name="stop" size={14} />
            </button>
          ) : (
            <button
              type="button"
              className="send-btn"
              onClick={submit}
              disabled={!canSend}
              aria-label="发送"
              title={setupIssue ?? '发送（Enter）'}
            >
              <Icon name="arrowUp" size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}