/**
 * CSV written from here is meant to be opened by Excel / WPS on Windows.
 * Those programs sniff the encoding, and without a UTF-8 BOM they fall back to
 * the system code page — Chinese headers come out as `锟斤拷`.
 *
 * The BOM is applied at the boundary where text turns into a file (the
 * `download` tool and the files page), never left to the model: it is one
 * invisible character the model has no way to verify, and asking for it in the
 * prompt only produces double BOMs or a stray `\ufeff` in the middle of a cell.
 */
export const CSV_BOM = '\uFEFF';

/** A filename (`报表.csv`) or MIME type that means "this is a CSV". */
export function isCsv(nameOrMime: string | undefined): boolean {
  if (!nameOrMime) return false;
  const value = nameOrMime.trim().toLowerCase();
  return value.endsWith('.csv') || value.startsWith('text/csv') || value.startsWith('application/csv');
}

/** Guarantees exactly one BOM in front, whatever the model pasted. */
export function ensureCsvBom(content: string): string {
  return `${CSV_BOM}${content.replace(/^\uFEFF+/, '')}`;
}