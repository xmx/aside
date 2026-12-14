import { useCallback, useEffect, useState } from 'react';
import { formatRelativeTime } from '../../shared/chat';
import type { VfsEntry } from '../../shared/vfs';
import { deleteVfs, downloadUrlFor, listVfs, readVfs } from '../../shared/vfs';
import { ConfirmButton } from '../../ui/components';
import { Icon } from '../../ui/Icon';

type FileKind = 'image' | 'html' | 'text' | 'other';

function kindOf(path: string): FileKind {
  if (/\.(png|jpe?g|gif|webp|svg)$/i.test(path)) return 'image';
  if (/\.html?$/i.test(path)) return 'html';
  if (/\.(txt|md|json|csv|log|js|ts|css)$/i.test(path)) return 'text';
  return 'other';
}

function nameOf(path: string): string {
  return path.split('/').pop() ?? path;
}

function sizeOf(size: number): string {
  return size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}

/**
 * The files the extension has written: generated pages, screenshots, exports.
 * Without this, `vfs_write_file` / `html_playground` leave no visible trace.
 */
export function FilesPage() {
  const [files, setFiles] = useState<VfsEntry[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ name: string; dataUrl: string } | null>(null);

  const refresh = useCallback(async () => {
    setFiles(await listVfs());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 2600);
    return () => window.clearTimeout(timer);
  }, [message]);

  const open = async (entry: VfsEntry) => {
    const kind = kindOf(entry.path);

    if (kind === 'html') {
      const url = chrome.runtime.getURL(`playground/index.html?path=${encodeURIComponent(entry.path)}`);
      await chrome.tabs.create({ url });
      return;
    }

    if (kind === 'image') {
      const content = await readVfs(entry.path);
      if (content?.startsWith('data:image/')) {
        setPreview({ name: nameOf(entry.path), dataUrl: content });
      } else {
        setMessage('这张图片打不开，试试下载');
      }
      return;
    }

    if (kind === 'text') {
      setMessage('文本文件请下载后用编辑器打开');
      return;
    }

    setMessage('这类文件只能下载');
  };

  const download = async (entry: VfsEntry) => {
    setBusy(entry.path);
    try {
      const content = await readVfs(entry.path);
      if (content == null) {
        setMessage('文件内容读不到，可能已被清理');
        return;
      }
      await chrome.downloads.download({
        url: downloadUrlFor(content, nameOf(entry.path)),
        filename: nameOf(entry.path),
        saveAs: true,
      });
    } finally {
      setBusy(null);
    }
  };

  const remove = async (entry: VfsEntry) => {
    setBusy(entry.path);
    try {
      await deleteVfs(entry.path);
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  if (files === null) {
    return (
      <div className="files-empty">
        <Icon name="refresh" size={12} /> 正在读取…
      </div>
    );
  }

  return (
    <div className="files">
      {files.length === 0 ? (
        <p className="files-empty">还没有文件。模型生成的页面、截图和导出的数据会出现在这里。</p>
      ) : null}

      {files.map((entry) => {
        const kind = kindOf(entry.path);
        const working = busy === entry.path;
        return (
          <div key={entry.path} className="file-row">
            <span className="file-icon" data-kind={kind} aria-hidden="true">
              <Icon name={kind === 'image' ? 'image' : kind === 'html' ? 'globe' : 'file'} size={13} />
            </span>

            <div className="file-text">
              <div className="file-name" title={entry.path}>
                {nameOf(entry.path)}
              </div>
              <div className="file-meta" title={entry.path}>
                {entry.path} · {sizeOf(entry.size)} · {formatRelativeTime(entry.updatedAt)}
              </div>
            </div>

            <div className="file-actions">
              <button type="button" className="file-action" onClick={() => void open(entry)} disabled={working}>
                {kind === 'html' ? '打开' : kind === 'image' ? '查看' : '预览'}
              </button>
              <button type="button" className="file-action" onClick={() => void download(entry)} disabled={working}>
                下载
              </button>
              <ConfirmButton
                className="file-action is-danger"
                ariaLabel={`删除文件：${nameOf(entry.path)}`}
                title="删除文件"
                confirmLabel="确认删除"
                disabled={working}
                onConfirm={() => void remove(entry)}
              >
                删除
              </ConfirmButton>
            </div>
          </div>
        );
      })}

      <div className="files-foot">
        <button type="button" className="file-action" onClick={() => void refresh()}>
          刷新
        </button>
        {message ? <span className="files-message">{message}</span> : null}
      </div>

      {preview ? (
        <div
          className="image-preview"
          role="dialog"
          aria-modal="true"
          aria-label="图片预览"
          onClick={() => setPreview(null)}
        >
          <img src={preview.dataUrl} alt={preview.name} />
          <button
            type="button"
            className="image-preview-close"
            aria-label="关闭预览"
            onClick={() => setPreview(null)}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}
    </div>
  );
}