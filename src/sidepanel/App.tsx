import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { checkConfig } from '../shared/agent/config';
import { WINDOW_SIZES } from '../shared/window';
import { BUILD_ID } from '../shared/build';
import { request } from '../shared/messaging';
import {
  DEFAULT_SETTINGS,
  clearSessions,
  deleteSession,
  getActiveSessionId,
  getSession,
  getSettings,
  listSessions,
  patchSettings,
  setActiveSessionId,
  takePendingPrompt,
  watchPendingPrompt,
  watchSettings,
} from '../shared/storage';
import type { MessageImage, PageContext, Session, Settings } from '../shared/types';
import { AppHeader } from './components/AppHeader';
import { ChatView } from './components/ChatView';
import { Composer } from './components/Composer';
import { SessionDrawer } from './components/SessionDrawer';
import { SettingsView, type SettingsPage } from './components/SettingsView';
import { useChat } from './useChat';

type View = 'chat' | 'settings';

export function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [view, setView] = useState<View>('chat');
  const [settingsPage, setSettingsPage] = useState<SettingsPage>('appearance');
  const [pageContext, setPageContext] = useState<PageContext | null>(null);
  const [contextLoading, setContextLoading] = useState(true);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [booted, setBooted] = useState(false);
  const [workerStale, setWorkerStale] = useState(false);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const { session, status, error, send, answer, stop, reset, loadSession } = useChat();
  const setupIssue = useMemo(() => checkConfig(settings), [settings]);

  // Refs let async paths (boot, queued prompts) read the freshest state.
  const sendRef = useRef(send);
  const settingsRef = useRef(settings);
  const contextRef = useRef(pageContext);
  useEffect(() => {
    sendRef.current = send;
    settingsRef.current = settings;
    contextRef.current = pageContext;
  }, [send, settings, pageContext]);

  const loadContext = useCallback(async () => {
    setContextLoading(true);
    try {
      // No tab id: the worker resolves "the page the user is on" itself, since
      // the panel now lives in its own window.
      const context = await request<PageContext | null>({ type: 'page.context' });
      setPageContext(context);
    } catch {
      setPageContext(null);
    } finally {
      setContextLoading(false);
    }
  }, []);

  // Boot: settings, last session, queued prompt.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [loaded, activeId, pending, storedSessions] = await Promise.all([
        getSettings(),
        getActiveSessionId(),
        takePendingPrompt(),
        listSessions(),
      ]);
      if (!alive) return;
      setSettings(loaded);
      setSessions(storedSessions);
      if (activeId) {
        const stored = await getSession(activeId);
        if (stored && alive) loadSession(stored);
      }
      if (pending) setPendingPrompt(pending);
      setBooted(true);
    })();
    return () => {
      alive = false;
    };
  }, [loadSession]);

  useEffect(() => watchSettings(setSettings), []);

  // The width preset is a window property, so apply it to the window we are
  // already in instead of waiting for the next open.
  useEffect(() => {
    const size = WINDOW_SIZES[settings.widthMode] ?? WINDOW_SIZES.default;
    void (async () => {
      try {
        const win = await chrome.windows.getCurrent();
        if (win?.type !== 'popup' || win.id == null || win.width === size.width) return;
        await chrome.windows.update(win.id, { width: size.width });
      } catch {
        // Not running inside our popup (preview, or opened as a tab).
      }
    })();
  }, [settings.widthMode]);

  // The panel reloads from disk on every open, the service worker does not:
  // compare build ids so a stale worker can be reported instead of failing
  // later with "unknown request".
  useEffect(() => {
    let alive = true;
    void request<{ build: string }>({ type: 'ping' })
      .then((info) => {
        if (alive) setWorkerStale(info.build !== BUILD_ID);
      })
      .catch(() => {
        if (alive) setWorkerStale(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(
    () =>
      watchPendingPrompt((prompt) => {
        setPendingPrompt(prompt);
        void takePendingPrompt();
      }),
    [],
  );

  // Keep the page chip in sync with the focused tab.
  useEffect(() => {
    void loadContext();

    const handleActivated = () => void loadContext();
    const handleUpdated = (_tabId: number, change: { status?: string; url?: string }) => {
      if (change.status === 'complete' || change.url) void loadContext();
    };

    chrome.tabs.onActivated.addListener(handleActivated);
    chrome.tabs.onUpdated.addListener(handleUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(handleActivated);
      chrome.tabs.onUpdated.removeListener(handleUpdated);
    };
  }, [loadContext]);

  // Run a prompt queued by the worker (context menu / commands).
  useEffect(() => {
    if (!booted || !pendingPrompt || contextLoading) return;
    setPendingPrompt(null);
    setView('chat');
    // Without a usable model config the queued prompt would just error out;
    // send the user to the form that fixes it.
    if (checkConfig(settingsRef.current)) {
      setSettingsPage('model');
      setView('settings');
      return;
    }
    sendRef.current(pendingPrompt, settingsRef.current.includePageContext ? contextRef.current : null);
  }, [booted, pendingPrompt, contextLoading]);

  const handleSend = useCallback(
    (text: string, images: MessageImage[] = []) => {
      send(text, settings.includePageContext ? pageContext : null, images);
    },
    [send, settings.includePageContext, pageContext],
  );

  const handleSettingsChange = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    void patchSettings(patch);
  }, []);

  const handleToggleContext = useCallback(() => {
    const next = !settings.includePageContext;
    handleSettingsChange({ includePageContext: next });
    if (next && !pageContext) void loadContext();
  }, [settings.includePageContext, pageContext, loadContext, handleSettingsChange]);

  const handleNewChat = useCallback(() => {
    reset();
    setDrawerOpen(false);
    setView('chat');
  }, [reset]);

  const handleOpenSessions = useCallback(async () => {
    setSessions(await listSessions());
    setDrawerOpen(true);
  }, []);

  const handleSelectSession = useCallback(
    (next: Session) => {
      loadSession(next);
      void setActiveSessionId(next.id);
      setDrawerOpen(false);
      setView('chat');
    },
    [loadSession],
  );

  const handleDeleteSession = useCallback(
    async (id: string) => {
      await deleteSession(id);
      setSessions(await listSessions());
      if (session.id === id) reset();
    },
    [session.id, reset],
  );

  const handleClearAll = useCallback(async () => {
    await clearSessions();
    setSessions([]);
    reset();
  }, [reset]);

  return (
    <div className="app">
      <AppHeader
        title={session.title}
        view={view}
        sessionsOpen={drawerOpen}
        onOpenSessions={() => {
          if (drawerOpen) setDrawerOpen(false);
          else void handleOpenSessions();
        }}
        onToggleView={() => setView((current) => (current === 'chat' ? 'settings' : 'chat'))}
      />

      <SessionDrawer
        open={drawerOpen}
        sessions={sessions}
        activeId={session.messages.length ? session.id : null}
        onClose={() => setDrawerOpen(false)}
        onNew={handleNewChat}
        onSelect={handleSelectSession}
        onDelete={(id) => void handleDeleteSession(id)}
      />

      {view === 'settings' ? (
        <SettingsView
          settings={settings}
          page={settingsPage}
          onPageChange={setSettingsPage}
          onChange={handleSettingsChange}
          onClearAll={handleClearAll}
          hasSessions={sessions.length > 0 || session.messages.length > 0}
          workerStale={workerStale}
        />
      ) : (
        <>
          <ChatView
            messages={session.messages}
            streaming={status === 'streaming'}
            error={error}
            onSuggestion={handleSend}
            onAnswer={answer}
          />
          <Composer
            streaming={status === 'streaming'}
            context={pageContext}
            contextLoading={contextLoading}
            includeContext={settings.includePageContext}
            onToggleContext={handleToggleContext}
            onRefreshContext={loadContext}
            setupIssue={setupIssue}
            onOpenSettings={() => {
              setSettingsPage('model');
              setView('settings');
            }}
            visionEnabled={settings.supportsVision}
            onSend={handleSend}
            onStop={stop}
          />
        </>
      )}
    </div>
  );
}