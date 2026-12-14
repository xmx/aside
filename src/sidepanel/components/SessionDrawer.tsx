import { useEffect } from 'react';
import { formatRelativeTime } from '../../shared/chat';
import type { Session } from '../../shared/types';
import { ConfirmButton } from '../../ui/components';
import { Icon } from '../../ui/Icon';

interface SessionDrawerProps {
  open: boolean;
  sessions: Session[];
  activeId: string | null;
  onClose: () => void;
  onNew: () => void;
  onSelect: (session: Session) => void;
  onDelete: (id: string) => void;
}

export function SessionDrawer({
  open,
  sessions,
  activeId,
  onClose,
  onNew,
  onSelect,
  onDelete,
}: SessionDrawerProps) {
  // Escape closes the drawer, like every other overlay.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="会话列表">
        <div className="drawer-head">
          <span className="drawer-title">会话</span>
          <button type="button" className="drawer-new" onClick={onNew}>
            <Icon name="plus" size={12} />
            新对话
          </button>
        </div>

        <div className="drawer-list">
          {sessions.length === 0 ? (
            <p className="drawer-empty">还没有会话，发一条消息就会出现在这里。</p>
          ) : (
            sessions.map((session) => (
              <div key={session.id} className="drawer-item" data-active={session.id === activeId}>
                <button type="button" className="drawer-item-main" onClick={() => onSelect(session)}>
                  <span className="drawer-item-title">{session.title}</span>
                  <span className="drawer-item-meta">
                    {formatRelativeTime(session.updatedAt)}
                    {session.messages.length ? ` · ${session.messages.length} 条` : ''}
                  </span>
                </button>
                <ConfirmButton
                  className="drawer-item-delete"
                  ariaLabel={`删除会话：${session.title}`}
                  title="删除会话"
                  confirmLabel="删除？"
                  onConfirm={() => onDelete(session.id)}
                >
                  <Icon name="trash" size={12} />
                </ConfirmButton>
              </div>
            ))
          )}
        </div>
      </aside>
    </>
  );
}