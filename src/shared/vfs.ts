/**
 * A tiny virtual file system on top of `chrome.storage.local`.
 *
 * Shared by the worker (tools that write files) and the panel (the files page
 * in settings), so both read the same index.
 */
import { ensureCsvBom, isCsv } from './csv';

export interface VfsEntry {
  path: string;
  size: number;
  updatedAt: number;
}

const INDEX_KEY = 'vfs:index';
const FILE_PREFIX = 'vfs:file:';

export async function listVfs(): Promise<VfsEntry[]> {
  const stored = await chrome.storage.local.get(INDEX_KEY);
  const entries = (stored[INDEX_KEY] as VfsEntry[] | undefined) ?? [];
  return Array.isArray(entries) ? entries.slice().sort((a, b) => b.updatedAt - a.updatedAt) : [];
}

export async function readVfs(path: string): Promise<string | null> {
  const key = `${FILE_PREFIX}${path}`;
  const stored = await chrome.storage.local.get(key);
  const value = stored[key];
  return typeof value === 'string' ? value : null;
}

export async function writeVfs(path: string, content: string): Promise<VfsEntry> {
  const entry: VfsEntry = { path, size: content.length, updatedAt: Date.now() };
  const entries = (await listVfs()).filter((item) => item.path !== path);
  entries.push(entry);
  await chrome.storage.local.set({ [`${FILE_PREFIX}${path}`]: content, [INDEX_KEY]: entries });
  return entry;
}

export async function deleteVfs(path: string): Promise<void> {
  const entries = (await listVfs()).filter((item) => item.path !== path);
  await chrome.storage.local.set({ [INDEX_KEY]: entries });
  await chrome.storage.local.remove(`${FILE_PREFIX}${path}`);
}

/** Keeps only the newest `keep` files whose path starts with `prefix`. */
export async function pruneVfs(prefix: string, keep: number): Promise<void> {
  const entries = await listVfs();
  const matching = entries.filter((item) => item.path.startsWith(prefix));
  if (matching.length <= keep) return;

  const stale = matching.sort((a, b) => b.updatedAt - a.updatedAt).slice(keep);
  const stalePaths = new Set(stale.map((item) => item.path));
  await chrome.storage.local.set({ [INDEX_KEY]: entries.filter((item) => !stalePaths.has(item.path)) });
  await chrome.storage.local.remove(stale.map((item) => `${FILE_PREFIX}${item.path}`));
}

/** Data URL for `chrome.downloads`, honouring payloads that are already one. */
export function downloadUrlFor(content: string, filename?: string): string {
  if (content.startsWith('data:')) return content;
  // CSV leaves here with a BOM and a CSV type, whatever the model wrote.
  if (isCsv(filename)) {
    return `data:text/csv;charset=utf-8,${encodeURIComponent(ensureCsvBom(content))}`;
  }
  return `data:text/plain;charset=utf-8,${encodeURIComponent(content)}`;
}