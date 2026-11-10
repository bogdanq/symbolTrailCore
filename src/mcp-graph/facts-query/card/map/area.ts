/** Область по префиксу: вызовы объявлений, соседи по import и история файлов. */
import { asIndex, graphsForRepo } from "../../../load.ts";
import type { QuerySource } from "../../../types.ts";
import { collectAreaCalls, type AreaCallStats } from "./area-calls.ts";
import {
  collectAreaFiles,
  areaFileRows,
  type AreaFileStats,
} from "./area-files.ts";
import type { AreaSlice } from "./model.ts";

export type { AreaSlice, AreaRow, Door } from "./model.ts";

export function areaSlice(
  src: QuerySource,
  area: string,
  repo?: string,
): AreaSlice {
  const calls: AreaCallStats = { doors: new Map(), inside: new Map() };

  const files: AreaFileStats = {
    neighbors: new Map(),
    hotspot: new Map(),
    seenFiles: new Set(),
  };

  const index = asIndex(src);
  const graphs = graphsForRepo(index, repo);

  collectAreaCalls(
    index.graphs,
    graphs,
    area,
    calls,
  );

  for (const graph of graphs) {
    collectAreaFiles(
      graph,
      area,
      files,
    );
  }

  const doors = [...calls.doors.values()].sort(
    (a, b) =>
      b.fanIn - a.fanIn ||
      a.name.localeCompare(b.name) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );

  const inside = [...calls.inside.values()].sort(
    (a, b) =>
      b.fanIn - a.fanIn ||
      a.hit.name.localeCompare(b.hit.name) ||
      a.hit.file.localeCompare(b.hit.file) ||
      a.hit.line - b.hit.line,
  );

  return {
    doors,
    inside: inside.map((row) => ({
      repo: row.hit.repo,
      symbol: row.hit.symbol,
      text: `${row.hit.name}   ${row.hit.file}:${row.hit.line}   fanIn ${row.fanIn}`,
      declaration: { ...row.hit, fanIn: row.fanIn },
    })),
    ...areaFileRows(files),
  };
}
