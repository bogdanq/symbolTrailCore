/** Сниппет сохраняет физические строки, даже когда представление склеивает их. */
import { asIndex, graphsForRepo } from "../load.ts";
import { absOf } from "../point.ts";
import { readSource } from "../source-read.ts";
import type { QuerySource } from "../types.ts";
import {
  rememberSnippet,
  sourceOutputActive,
  type SnippetPiece,
} from "./output.ts";

type SnippetSite = { file: string; repo?: string; line?: number };
export type SnippetLine = { line: number; text: string };

export function rememberSourceSnippet(
  src: QuerySource,
  site: SnippetSite,
  lines: readonly SnippetLine[],
): void {
  if (!sourceOutputActive() || !lines.length) return;

  const graphs = graphsForRepo(asIndex(src), site.repo).filter(
    (graph) => graph.fileMap[site.file],
  );

  if (graphs.length !== 1) return;

  const graph = graphs[0];
  const absolute = absOf(graph.fileMap, site.file);

  if (!absolute) return;

  const source = readSource(absolute);

  if (!source) return;

  const pieces: SnippetPiece[] = [];
  let offset = 0;

  for (const line of lines) {
    if (source.lines[line.line - 1]?.trim() === line.text) {
      pieces.push({
        start: offset,
        end: offset + line.text.length,
        source: {
          absolute,
          file: site.file,
          repo: graph.repo ?? site.repo,
          hash: source.hash,
          line: line.line,
        },
      });
    }

    offset += line.text.length + 1;
  }

  rememberSnippet(
    { ...site, snippet: lines.map((line) => line.text).join(" ") },
    pieces,
  );
}
