/** Покрытие строк файла коммитами и сводки blame по области. */
import {
  sqlAreaBlameCounts,
  sqlBlameAtLine,
  sqlBlameShas,
} from "../../sqlite/store";
import type { GraphData } from "../types";

export function areaBlameCounts(
  graph: GraphData,
  prefix: string,
): Map<string, number> {
  if (graph.sql) return sqlAreaBlameCounts(graph.sql, prefix);

  const counts = new Map<string, number>();

  for (const file of Object.keys(graph.gitMap?.blame ?? {})) {
    if (file !== prefix && !file.startsWith(`${prefix}/`)) continue;

    counts.set(
      file,
      blameShas(
        graph,
        file,
        1,
        Number.MAX_SAFE_INTEGER,
      ).length,
    );
  }

  return counts;
}

export function blameShas(
  graph: GraphData,
  file: string,
  lineStart: number,
  lineEnd: number,
): string[] {
  if (graph.sql)
    return sqlBlameShas(
      graph.sql,
      file,
      lineStart,
      lineEnd,
    );

  const covering: string[] = [];
  const seen = new Set<string>();

  for (const r of graph.gitMap?.blame[file] ?? []) {
    if (r.end < lineStart || r.start > lineEnd) continue;

    if (seen.has(r.sha)) continue;

    seen.add(r.sha);
    covering.push(r.sha);
  }

  return covering;
}

export function blameAtLine(
  graph: GraphData,
  file: string,
  line: number,
): string | undefined {
  if (graph.sql)
    return sqlBlameAtLine(
      graph.sql,
      file,
      line,
    );

  return (graph.gitMap?.blame[file] ?? []).find(
    (r) => r.start <= line && line <= r.end,
  )?.sha;
}
