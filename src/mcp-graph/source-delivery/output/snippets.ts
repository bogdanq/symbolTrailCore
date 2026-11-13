/** Сопоставление фрагментов сниппета с напечатанными местами одного файла. */
import type { SourceLine } from "../types.ts";

export type SnippetPiece = { start: number; end: number; source: SourceLine };

export type SnippetSite = {
  file: string;
  repo?: string;
  line?: number | string;
  snippet?: string;
};

export function snippetKey(site: SnippetSite): string {
  return JSON.stringify([
    site.repo,
    site.file,
    Number(site.line),
    site.snippet?.trim(),
  ]);
}

export function snippetSpans(
  text: string,
  sites: readonly SnippetSite[],
  snippets: ReadonlyMap<string, readonly SnippetPiece[]>,
) {
  const parts = new Map<
    string,
    { start: number; end: number; lines: SourceLine[] }
  >();

  for (const site of sites) {
    const snippet = site.snippet?.trim();

    if (!snippet) continue;

    const offset = text.lastIndexOf(snippet);

    if (offset < 0) continue;

    for (const piece of snippets.get(snippetKey(site)) ?? []) {
      const start = offset + piece.start;
      const end = offset + piece.end;
      const key = `${start}:${end}`;
      const previous = parts.get(key);

      if (previous) previous.lines.push(piece.source);

      else parts.set(key, { start, end, lines: [piece.source] });
    }
  }

  return [...parts.values()].sort((a, b) => a.start - b.start || b.end - a.end);
}
