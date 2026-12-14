import { useCallback, useEffect, useRef, useState } from 'react';
import { createMessage, createSession, deriveTitle } from '../shared/chat';
import { connectAgent, type AgentEvent, type AgentRun } from '../shared/messaging';
import { setActiveSessionId, upsertSession } from '../shared/storage';
import type { ChatMessage, MessageImage, PageContext, Session, ToolStep, UserPrompt } from '../shared/types';

export type ChatStatus = 'idle' | 'streaming';

export interface ChatController {
  session: Session;
  status: ChatStatus;
  error: string | null;
  send: (text: string, pageContext: PageContext | null, images?: MessageImage[]) => void;
  /** Answers a question the model asked mid-run. */
  answer: (id: string, value: string) => void;
  stop: () => void;
  reset: () => void;
  loadSession: (session: Session) => void;
}

const PERSIST_DELAY = 300;

/**
 * Owns the active conversation: optimistic user message, streaming assistant
 * message over a long-lived port, cancellation and debounced persistence.
 */
export function useChat(): ChatController {
  const [session, setSession] = useState<Session>(() => createSession());
  const [status, setStatus] = useState<ChatStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const sessionRef = useRef(session);
  const portRef = useRef<chrome.runtime.Port | null>(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  // Debounced persistence: streaming produces a state update per chunk.
  useEffect(() => {
    if (session.messages.length === 0) return;
    const timer = setTimeout(() => {
      void upsertSession(session);
      void setActiveSessionId(session.id);
    }, PERSIST_DELAY);
    return () => clearTimeout(timer);
  }, [session]);

  const updateLastAssistant = useCallback((updater: (message: ChatMessage) => ChatMessage) => {
    setSession((prev) => {
      const messages = prev.messages.slice();
      const index = messages.length - 1;
      const last = messages[index];
      if (!last || last.role !== 'assistant') return prev;
      messages[index] = updater(last);
      const next = { ...prev, messages, updatedAt: Date.now() };
      sessionRef.current = next;
      return next;
    });
  }, []);

  /** Records a tool start/finish on the assistant message being written. */
  const recordTool = useCallback(
    (event: Extract<AgentEvent, { type: 'tool' }>) => {
      updateLastAssistant((message) => {
        const steps: ToolStep[] = (message.steps ?? []).slice();
        const index = steps.findIndex((step) => step.id === event.id);
        const status: ToolStep['status'] = event.status === 'start' ? 'running' : event.status;
        if (index >= 0) {
          steps[index] = { ...steps[index], name: event.name, status, detail: event.detail ?? steps[index].detail };
        } else {
          steps.push({ id: event.id, name: event.name, status, detail: event.detail });
        }
        return { ...message, steps };
      });
    },
    [updateLastAssistant],
  );

  /** Nothing should be left spinning once the stream ends. */
  const settleSteps = useCallback(() => {
    updateLastAssistant((message) => {
      const hasRunning = message.steps?.some((step) => step.status === 'running');
      const hasPendingAsk = message.asks?.some((ask) => ask.status === 'pending');
      if (!hasRunning && !hasPendingAsk) return message;

      return {
        ...message,
        ...(hasRunning
          ? { steps: message.steps?.map((step) => (step.status === 'running' ? { ...step, status: 'ok' } : step)) }
          : {}),
        // A question nobody answered cannot be answered any more.
        ...(hasPendingAsk
          ? {
              asks: message.asks?.map((ask) =>
                ask.status === 'pending' ? { ...ask, status: 'closed' as const } : ask,
              ),
            }
          : {}),
      };
    });
  }, [updateLastAssistant]);

  /** The model asked something; render it on the message being written. */
  const recordAsk = useCallback(
    (event: Extract<AgentEvent, { type: 'ask' }>) => {
      const prompt: UserPrompt = {
        id: event.id,
        question: event.question,
        options: event.options,
        allowFreeText: event.allowFreeText,
        status: 'pending',
      };
      updateLastAssistant((message) => ({ ...message, asks: [...(message.asks ?? []), prompt] }));
    },
    [updateLastAssistant],
  );

  const answer = useCallback(
    (id: string, value: string) => {
      const port = portRef.current;
      if (port) {
        try {
          port.postMessage({ type: 'answer', id, answer: value });
        } catch {
          // Port already gone; the run will time out or be settled below.
        }
      }
      updateLastAssistant((message) => ({
        ...message,
        asks: (message.asks ?? []).map((ask) =>
          ask.id === id ? { ...ask, status: 'answered' as const, answer: value } : ask,
        ),
      }));
    },
    [updateLastAssistant],
  );

  const detach = useCallback(() => {
    const port = portRef.current;
    portRef.current = null;
    if (!port) return;
    try {
      port.disconnect();
    } catch {
      // Already disconnected.
    }
  }, []);

  const stop = useCallback(() => {
    const port = portRef.current;
    if (port) {
      try {
        port.postMessage({ type: 'cancel' });
      } catch {
        // Port already closed.
      }
    }
    detach();
    setStatus('idle');
    updateLastAssistant((message) => {
      if (message.status !== 'streaming') return message;
      return message.content.trim()
        ? { ...message, status: 'done' }
        : { ...message, status: 'error', content: '已停止生成。' };
    });
  }, [detach, updateLastAssistant]);

  const send = useCallback(
    (text: string, pageContext: PageContext | null, images: MessageImage[] = []) => {
      const trimmed = text.trim();
      if ((!trimmed && images.length === 0) || portRef.current) return;

      const base = sessionRef.current;
      const userMessage: ChatMessage = {
        ...createMessage('user', trimmed, pageContext?.url),
        ...(images.length ? { images } : {}),
      };
      const assistantMessage = createMessage('assistant', '', pageContext?.url);
      const messages = [...base.messages, userMessage, assistantMessage];
      const next: Session = {
        ...base,
        title: base.messages.length === 0 ? deriveTitle(trimmed || '图片') : base.title,
        messages,
        updatedAt: Date.now(),
      };

      sessionRef.current = next;
      setSession(next);
      setError(null);
      setStatus('streaming');

      const port = connectAgent();
      portRef.current = port;
      let settled = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        if (portRef.current === port) portRef.current = null;
        setStatus('idle');
        try {
          port.disconnect();
        } catch {
          // Already disconnected.
        }
      };

      port.onMessage.addListener((event: AgentEvent) => {
        if (event.type === 'delta') {
          updateLastAssistant((message) => ({ ...message, content: message.content + event.text }));
          return;
        }
        if (event.type === 'tool') {
          recordTool(event);
          return;
        }
        if (event.type === 'ask') {
          recordAsk(event);
          return;
        }
        if (event.type === 'error') {
          settleSteps();
          setError(event.error);
          updateLastAssistant((message) => ({
            ...message,
            status: 'error',
            content: message.content || `请求失败：${event.error}`,
          }));
          finish();
          return;
        }
        settleSteps();
        updateLastAssistant((message) => ({ ...message, status: 'done' }));
        finish();
      });

      port.onDisconnect.addListener(() => {
        if (settled) return;
        settleSteps();
        updateLastAssistant((message) =>
          message.status === 'streaming' ? { ...message, status: 'done' } : message,
        );
        finish();
      });

      const payload: AgentRun = { type: 'run', messages, pageContext };
      try {
        port.postMessage(payload);
      } catch (event) {
        setError(event instanceof Error ? event.message : String(event));
        finish();
      }
    },
    [updateLastAssistant],
  );

  const reset = useCallback(() => {
    stop();
    const fresh = createSession();
    sessionRef.current = fresh;
    setSession(fresh);
    setError(null);
    void setActiveSessionId(null);
  }, [stop]);

  const loadSession = useCallback((next: Session) => {
    sessionRef.current = next;
    setSession(next);
    setStatus('idle');
    setError(null);
  }, []);

  return { session, status, error, send, answer, stop, reset, loadSession };
}