/** Объявления области и fanIn внешних и внутренних вызовов. */
import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import { areaFacts } from "../../../store/index.ts";
import { isTestFile } from "../../shared.ts";
import type { GraphData } from "../../../types.ts";
import { underPrefix } from "../shared/repo.ts";
import type { DeclHit, Door } from "./model.ts";

export type AreaCallStats = {
  doors: Map<string, Door>;
  inside: Map<string, { hit: DeclHit; fanIn: number }>;
};

type AreaDeclarations = {
  symbols: Map<string, DeclHit>;
  names: Map<string, DeclHit[]>;
};

/** Имя метода не определяет его владельца; без symbol сохраняем координату объявления. */
function placeKey(hit: DeclHit): string {
  return JSON.stringify([
    hit.repo ?? "",
    hit.file,
    hit.symbol ?? [hit.name, hit.line],
  ]);
}

function namedDeclaration(
  decls: AreaDeclarations,
  file: string,
  name: string,
): DeclHit | undefined {
  const matches = decls.names.get(`${file}\0${name}`);

  return matches?.length === 1 ? matches[0] : undefined;
}

function markSelectors(decls: AreaDeclarations): void {
  for (const matches of decls.names.values()) {
    if (matches.length < 2) continue;

    const counts = new Map<number, number>();

    for (const hit of matches) {
      counts.set(hit.line, (counts.get(hit.line) ?? 0) + 1);
    }

    for (const hit of matches) {
      hit.exactSelector = Boolean(hit.symbol && counts.get(hit.line)! > 1);
      hit.lineSelector = !hit.exactSelector;
    }
  }
}

function doorOf(
  graph: GraphData,
  decls: AreaDeclarations,
  area: string,
  originFile: string,
  name: string,
  originSymbol?: string,
): DeclHit | undefined {
  if (originSymbol) {
    const bySymbol = decls.symbols.get(originSymbol);

    return bySymbol && underPrefix(area, bySymbol.file) ? bySymbol : undefined;
  }

  const showcase = graph.fileMap[originFile]?.exports[name];

  if (showcase) {
    if (!underPrefix(area, showcase.file)) return undefined;

    return (
      namedDeclaration(
        decls,
        showcase.file,
        name,
      ) ?? {
        name,
        file: showcase.file,
        line: showcase.line,
        repo: graph.repo,
        lineSelector:
          (decls.names.get(`${showcase.file}\0${name}`)?.length ?? 0) > 1,
      }
    );
  }

  if (!underPrefix(area, originFile)) return undefined;

  return namedDeclaration(
    decls,
    originFile,
    name,
  );
}

function rememberDecl(
  decls: AreaDeclarations,
  file: string,
  fact: Fact,
  repo?: string,
): void {
  if (fact.role !== "decl") return;

  const hit: DeclHit = {
    name: fact.name,
    file,
    line: fact.line,
    repo,
    ...(fact.symbol ? { symbol: fact.symbol } : {}),
  };

  const key = `${file}\0${fact.name}`;
  const matches = decls.names.get(key) ?? [];

  matches.push(hit);
  decls.names.set(key, matches);

  if (fact.symbol) decls.symbols.set(fact.symbol, hit);
}

export function collectAreaCalls(
  graphs: GraphData[],
  areaGraphs: GraphData[],
  area: string,
  stats: AreaCallStats,
): void {
  const { doors, inside } = stats;
  const selected = new Set(areaGraphs);

  const byRepo = new Map(
    graphs.map((graph) => [graph.repo ?? graph.sql?.repo, graph]),
  );

  const declarations = new Map<GraphData, AreaDeclarations>();
  const calls: { graph: GraphData; file: string; fact: Fact }[] = [];

  for (const graph of graphs) {
    const decls: AreaDeclarations = {
      symbols: new Map(),
      names: new Map(),
    };

    if (selected.has(graph)) declarations.set(graph, decls);

    for (const row of areaFacts(graph, area)) {
      if (selected.has(graph) && underPrefix(area, row.file)) {
        rememberDecl(
          decls,
          row.file,
          row.fact,
          graph.repo,
        );
      }

      if (
        row.fact.role === "call" &&
        row.fact.origin?.file &&
        underPrefix(area, row.fact.origin.file)
      ) {
        calls.push({ graph, ...row });
      }
    }

    markSelectors(decls);
  }

  for (const row of calls) {
    const origin = row.fact.origin;

    if (!origin) continue;

    const graph = origin.repo ? byRepo.get(origin.repo) : row.graph;
    const decls = graph ? declarations.get(graph) : undefined;

    if (!graph || !decls) continue;

    const originFile = origin.file;

    if (isTestFile(row.graph, row.file)) continue;

    if (!selected.has(row.graph) || !underPrefix(area, row.file)) {
      const door = doorOf(
        graph,
        decls,
        area,
        originFile,
        row.fact.name,
        origin.symbol,
      );

      if (!door) continue;

      const key = placeKey(door);
      const prev = doors.get(key);

      if (prev) prev.fanIn += 1;

      else doors.set(key, { ...door, fanIn: 1 });

      continue;
    }

    const hit = origin.symbol
      ? decls.symbols.get(origin.symbol)
      : namedDeclaration(
          decls,
          originFile,
          row.fact.name,
        );

    if (!hit) continue;

    const key = placeKey(hit);
    const prev = inside.get(key);

    if (prev) prev.fanIn += 1;

    else inside.set(key, { hit, fanIn: 1 });
  }
}
