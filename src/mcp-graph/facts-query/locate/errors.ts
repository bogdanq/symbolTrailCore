/** Ambiguous why+hits. Не usedBy. */
import type { Fact } from "../../../code-index/fact-graph/index";
import type {
  FactPoint,
  FactsEnvelope,
  GraphData,
  SearchHit,
} from "../../types";
import { type DeclRow, hitFromFact, stampRepo } from "../shared";

export type Located =
  | {
      fileId: string;
      fact: Fact | null;
      name: string;
      repo?: string;
      /** Курсор указывает на файловую цель импорта, у которой нет symbol. */
      importedFile?: true;
    }
  | { error: FactsEnvelope };

export function hitsFromDecls(rows: DeclRow[]): SearchHit[] {
  return rows.map(({ file, fact, repo }) =>
    hitFromFact(
      file,
      fact,
      repo,
    ),
  );
}

export function hitFromLocated(
  graph: GraphData,
  loc: Exclude<Located, { error: FactsEnvelope }>,
  name: string,
): SearchHit {
  return hitFromFact(
    loc.fileId,
    {
      line: loc.fact?.line ?? 0,
      role: loc.fact?.role ?? (loc.importedFile ? "file" : "decl"),
      name: loc.fact?.name ?? name,
      symbol: loc.fact?.symbol,
    },
    loc.repo ?? graph.repo,
  );
}

function stampError(graph: GraphData, env: FactsEnvelope): FactsEnvelope {
  if (graph.repo) {
    if (env.of) stampRepo(env.of, graph.repo);

    for (const h of env.hits ?? []) stampRepo(h, graph.repo);
  }

  return env;
}

function declPoint(
  file: string,
  name: string,
  line: number,
  repo?: string,
): FactPoint {
  return stampRepo({ file, name, role: "decl", line }, repo);
}

function noEdgeHits(
  of: FactPoint,
  hits: SearchHit[],
  error: string,
  wrap: (env: FactsEnvelope) => FactsEnvelope,
): Located {
  return {
    error: wrap({
      of,
      count: hits.length,
      sites: [],
      hits,
      error,
      why: { reason: "no-edge" },
    }),
  };
}

function stampWrap(graph: GraphData): (env: FactsEnvelope) => FactsEnvelope {
  return (env) => stampError(graph, env);
}

export function ambiguousAtLine(
  graph: GraphData,
  fileId: string,
  line: number,
  rows: DeclRow[],
): Located {
  return noEdgeHits(
    declPoint(
      fileId,
      rows[0]?.fact.name ?? "",
      line,
      graph.repo,
    ),
    hitsFromDecls(rows),
    "Несколько decl на этой строке — укажи symbol",
    stampWrap(graph),
  );
}

function ambiguousSameName(
  graph: GraphData,
  name: string,
  rows: DeclRow[],
  error: string,
): Located {
  return noEdgeHits(
    declPoint(
      rows[0]?.file ?? "",
      name,
      rows[0]?.fact.line ?? 0,
      graph.repo,
    ),
    hitsFromDecls(rows),
    error,
    stampWrap(graph),
  );
}

export function ambiguousDecls(
  graph: GraphData,
  name: string,
  rows: DeclRow[],
): Located {
  return ambiguousSameName(
    graph,
    name,
    rows,
    "Несколько decl одного имени — укажи line",
  );
}

export function ambiguous(
  graph: GraphData,
  name: string,
  rows: DeclRow[],
): Located {
  return ambiguousSameName(
    graph,
    name,
    rows,
    "Несколько origin одного имени — укажи file",
  );
}

export function ambiguousExports(
  graph: GraphData,
  of: FactPoint,
  hits: SearchHit[],
): Located {
  return noEdgeHits(
    of,
    hits,
    "Несколько origin одного имени — укажи file",
    stampWrap(graph),
  );
}

export function stampFail(graph: GraphData, env: FactsEnvelope): Located {
  return { error: stampError(graph, env) };
}

type Found = { graph: GraphData; loc: Located };

function hitsOfFound(name: string, found: Found[]): SearchHit[] {
  const hits: SearchHit[] = [];

  for (const { graph, loc } of found) {
    if (!("error" in loc)) {
      hits.push(
        hitFromLocated(
          graph,
          loc,
          name,
        ),
      );

      continue;
    }

    for (const hit of loc.error.hits ?? []) {
      hits.push(stampRepo({ ...hit }, hit.repo ?? graph.repo));
    }
  }

  return hits;
}

export function ambiguousRepos(name: string, found: Found[]): Located {
  const hits = hitsOfFound(name, found);
  const first = hits[0];

  return noEdgeHits(
    declPoint(
      first?.file ?? "",
      name,
      first?.line ?? 0,
      first?.repo,
    ),
    hits,
    "Несколько origin одного имени — укажи repo",
    (env) => env,
  );
}

export type { Found };
