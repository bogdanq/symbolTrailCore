/** Условия семантической выборки и единый адрес результата карт и SQLite. */
import type { GraphData, SearchHit } from "../../../types";
import { hitFromFact, nameForChunk } from "../../shared";

export type SemanticSelection = {
  phrase: string;
  repo?: string;
  filePattern?: string;
  langPattern?: string;
};

export function hitFromSemanticChunk(
  graph: GraphData,
  chunk: { file: string; line: number; symbol?: string | null },
): SearchHit {
  const symbol = chunk.symbol ?? undefined;

  const name = nameForChunk(graph, {
    file: chunk.file,
    line: chunk.line,
    symbol,
    span_start: 0,
    span_end: 0,
    text: "",
  });

  return hitFromFact(
    chunk.file,
    { line: chunk.line, role: symbol ? "decl" : "file", name, symbol },
    graph.repo,
  );
}
