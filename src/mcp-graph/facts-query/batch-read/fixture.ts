/** Независимые большие выборки и наблюдение выполненных SQL-чтений. */
import type { Fact } from "../../../code-index/fact-graph/index.ts";
import {
  openIndex,
  readFileSkeleton,
  writeRepo,
  type IndexDb,
} from "../../../sqlite/store.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import type { GraphData, LoadedIndex } from "../../types.ts";
import { decl, fact, project } from "../card/fixture.ts";

export const POINT_COUNT = 405;
export const HISTORY_SHA = "a".repeat(40);

export function batchGraph(
  options: { parents?: boolean; calls?: boolean } = {},
): GraphData {
  const points: Fact[] = [];
  const declarations: Fact[] = [];

  for (let index = 0; index < POINT_COUNT; index++) {
    const parent = `a.js///host${index}/function`;

    if (options.parents) {
      declarations.push(
        decl(
          "a.js",
          `host${index}`,
          index * 2 + 1,
        ),
      );
    }

    const point = decl(
      "a.js",
      options.parents ? "value" : "run",
      index * 2 + 2,
      {
        symbol: `a.js//host${index}/${options.parents ? "value/variable" : "run/function"}`,
        ...(options.parents ? { parent, declKind: "variable" } : {}),
      },
    );

    points.push(point);
    declarations.push(point);
  }

  const graph = project({ "a.js": declarations }, "/batch");
  graph.repo = "app";
  graph.meta.version = "batch-read";

  if (options.calls) {
    const entry = decl(
      "caller.js",
      "entry",
      1,
    );

    const caller = project({
      "caller.js": [
        entry,
        ...points.map((point, index) =>
          fact(
            "caller.js",
            "call",
            point.name,
            index + 2,
            {
              parent: entry.symbol,
              origin: { file: "a.js", symbol: point.symbol },
            },
          ),
        ),
      ],
    });

    Object.assign(graph.fileMap, caller.fileMap);
    Object.assign(graph.factsMap, caller.factsMap);
  }

  const addresses = points.map((point) => ({
    file: "a.js",
    symbol: point.symbol,
  }));

  const otherSha = "b".repeat(40);

  graph.gitMap = {
    commits: {
      [HISTORY_SHA]: { author: "author", at: "2026-10-25", message: "batch" },
      [otherSha]: { author: "author", at: "2026-10-25", message: "overlap" },
    },
    blame: {},
    decl_lines: {},
    sha_points: { [HISTORY_SHA]: addresses, [otherSha]: addresses },
  };

  graph.issueMap = {
    issues: {
      "GRAPH-1": { id: "GRAPH-1", title: "batch", status: "", url: "" },
    },
    commit_issue: { [HISTORY_SHA]: ["GRAPH-1"], [otherSha]: ["GRAPH-1"] },
  };

  graph.chunkMap = {
    chunks: points.map((point) => ({
      file: "a.js",
      symbol: point.symbol,
      line: point.line,
      span_start: point.line,
      span_end: point.line + 1,
      text: "batchprobe todo",
    })),
  };

  return graph;
}

export function observeSql(db: IndexDb) {
  const prepare = db.prepare.bind(db);
  const reads: string[] = [];

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);

    for (const method of ["all", "get"] as const) {
      const execute = statement[method].bind(statement);

      const observed = (...args: unknown[]) => {
        reads.push(sql);

        return execute(...args);
      };

      if (method === "all") statement.all = observed as typeof statement.all;

      else statement.get = observed;
    }

    return statement;
  }) as typeof db.prepare;

  return reads;
}

export async function withSqlGraph(
  graph: GraphData,
  run: (context: {
    index: LoadedIndex;
    reads: string[];
    db: IndexDb;
  }) => Promise<void>,
): Promise<void> {
  const db = openIndex(":memory:");
  const repo = graph.repo!;

  try {
    writeRepo(
      db,
      repo,
      {
        fileMap: graph.fileMap,
        factsMap: graph.factsMap,
        gitMap: graph.gitMap!,
        issueMap: graph.issueMap!,
        chunkMap: graph.chunkMap!,
        libs: graph.libs,
      },
      { root: graph.meta.root, at: "batch-read" },
    );

    const sql = graphFromMaps(
      readFileSkeleton(db, repo),
      {},
      graph.meta,
      { repo },
    );

    sql.sql = { db, repo };
    const index = indexFromMaps([sql], graph.meta);
    index.db = db;
    index.dbPath = ":memory:";

    await run({ index, db, reads: observeSql(db) });
  }

  finally {
    db.close();
  }
}
