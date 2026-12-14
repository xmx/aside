import { IconButton } from '../../ui/components';

interface AppHeaderProps {
  title: string;
  view: 'chat' | 'settings';
  sessionsOpen: boolean;
  onOpenSessions: () => void;
  onToggleView: () => void;
}

export function AppHeader({ title, view, sessionsOpen, onOpenSessions, onToggleView }: AppHeaderProps) {
  return (
    <header className="app-header">
      <button
        type="button"
        className="icon-btn menu-toggle"
        data-open={sessionsOpen}
        aria-label="会话列表"
        aria-expanded={sessionsOpen}
        title="会话列表"
        onClick={onOpenSessions}
      >
        <span className="menu-lines" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </button>
      <div className="app-header-title">
        <span className="app-header-name">Aside</span>
        <span className="app-header-sep">/</span>
        <span className="app-header-session" title={title}>
          {view === 'settings' ? '设置' : title}
        </span>
      </div>
      <div className="app-header-actions">
        {view === 'chat' ? (
          <IconButton icon="settings" label="设置" onClick={onToggleView} />
        ) : (
          <IconButton icon="chevronLeft" label="返回对话" onClick={onToggleView} />
        )}
      </div>
    </header>
  );
}