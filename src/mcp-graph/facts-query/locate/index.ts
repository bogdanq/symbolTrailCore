/** file + symbol + line + column → Located. Не usedBy. */
import { asIndex, graphsForRepo } from "../../load";
import { definingFileHits, fileNear, resolveFileHits } from "../../point";
import {
  factsFail,
  type FactPoint,
  type FactsQuery,
  type GraphData,
  type QuerySource,
} from "../../types";
import { pointFromFact, stampRepo } from "../shared";
import { ambiguousRepos, type Found, type Located } from "./errors";
import { locatePointOne } from "./one";

export type { Located } from "./errors";
export { preferDecl } from "./pick";

function nearAll(graphs: GraphData[], file: string) {
  const seen = new Set<string>();
  const near: { file: string; name: string }[] = [];
  for (const g of graphs) {
    for (const row of fileNear(g.fileMap, file)) {
      const key = `${g.repo ?? ""}|${row.file}`;
      if (seen.has(key)) continue;
      seen.add(key);
      near.push(row);
      if (near.length >= 5) return near;
    }
  }
  return near;
}

function pickFound(name: string, found: Found[]): Located {
  if (found.length === 1) return found[0]!.loc;
  if (found.length > 1) return ambiguousRepos(name, found);
  return {
    error: factsFail(`Экспорт не найден: ${name}`, { why: { reason: "no-name" } }),
  };
}

function keepsAmbiguousEdge(loc: Located): boolean {
  return (
    "error" in loc &&
    loc.error.why?.reason === "no-edge" &&
    (loc.error.hits?.length ?? 0) > 1
  );
}

function foundInGraphs(src: QuerySource, graphs: GraphData[], q: FactsQuery): Found[] {
  const found: Found[] = [];
  for (const graph of graphs) {
    const loc = locatePointOne(src, graph, q);
    if ("error" in loc && !keepsAmbiguousEdge(loc)) continue;
    found.push({ graph, loc });
  }
  return found;
}

function locateNameMany(src: QuerySource, graphs: GraphData[], q: FactsQuery): Located {
  const symbol = q.symbol!;
  const exportHits = definingFileHits(asIndex(src), symbol, q.repo);
  if (exportHits.length === 1) {
    const hit = exportHits[0]!;
    return locatePointOne(src, hit.graph, { ...q, file: hit.fileId });
  }
  if (exportHits.length > 1) {
    return ambiguousRepos(
      symbol,
      exportHits.map((hit) => ({
        graph: hit.graph,
        loc: locatePointOne(src, hit.graph, { ...q, file: hit.fileId }),
      })),
    );
  }
  return pickFound(symbol, foundInGraphs(src, graphs, q));
}

function locateFileMany(src: QuerySource, graphs: GraphData[], q: FactsQuery): Located {
  const found: Found[] = resolveFileHits(asIndex(src), q.file!, q.repo).map((hit) => ({
    graph: hit.graph,
    loc: locatePointOne(src, hit.graph, q),
  }));
  if (found.length === 0) {
    return {
      error: factsFail(`Файл не найден: ${q.file}`, { near: nearAll(graphs, q.file!) }),
    };
  }
  return pickFound(q.symbol ?? q.file!, found);
}

function locatePointMany(src: QuerySource, graphs: GraphData[], q: FactsQuery): Located {
  if (!q.file && q.symbol) return locateNameMany(src, graphs, q);
  if (!q.file) return { error: factsFail("Укажи file и/или symbol") };
  return locateFileMany(src, graphs, q);
}

export function locatePoint(src: QuerySource, q: FactsQuery): Located {
  const index = asIndex(src);
  const graphs = graphsForRepo(index, q.repo);

  if (q.repo && graphs.length === 0) {
    return { error: factsFail(`Репо не найден: ${q.repo}`) };
  }

  if (graphs.length === 1) return locatePointOne(index, graphs[0]!, q);

  return locatePointMany(index, graphs, q);
}

export function ofFromLocated(located: Extract<Located, { fileId: string }>): FactPoint {
  if (located.fact) return pointFromFact(located.fileId, located.fact, located.repo);
  return stampRepo(
    {
      file: located.fileId,
      name: located.name,
      role: "file",
      line: 0,
    },
    located.repo,
  );
}
