import type { ChatMessage, Session } from './types';

export function createId(): string {
  return crypto.randomUUID();
}

export function createSession(): Session {
  const now = Date.now();
  return { id: createId(), title: '新对话', createdAt: now, updatedAt: now, messages: [] };
}

export function createMessage(role: ChatMessage['role'], content: string, contextUrl?: string): ChatMessage {
  return {
    id: createId(),
    role,
    content,
    createdAt: Date.now(),
    status: role === 'assistant' ? 'streaming' : 'done',
    ...(contextUrl ? { contextUrl } : {}),
  };
}

/** A short, human readable title for a conversation. */
export function deriveTitle(text: string): string {
  const firstLine = text.trim().split('\n')[0]?.trim() ?? '';
  const cleaned = firstLine.replace(/\s+/g, ' ');
  if (!cleaned) return '新对话';
  return cleaned.length > 28 ? `${cleaned.slice(0, 28)}…` : cleaned;
}

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

/** "刚刚 / 12 分钟前 / 昨天 14:20 / 3月2日" — for the session list. */
export function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;
  if (diff < 60_000) return '刚刚';
  if (diff < 60 * 60_000) return `${Math.floor(diff / 60_000)} 分钟前`;

  const date = new Date(timestamp);
  const today = new Date();
  const sameDay =
    date.getFullYear() === today.getFullYear() &&
    date.getMonth() === today.getMonth() &&
    date.getDate() === today.getDate();
  if (sameDay) return `今天 ${formatTime(timestamp)}`;

  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return `昨天 ${formatTime(timestamp)}`;

  if (date.getFullYear() === today.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}