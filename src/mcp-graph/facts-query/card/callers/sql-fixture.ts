/** Снимки и наблюдение SQL для регрессионных проверок callers. */
import fs from "node:fs";
import path from "node:path";
import { extractFacts } from "../../../../code-index/lang";
import {
  readFileSkeleton,
  readPublication,
  type IndexDb,
  type RepoMaps,
} from "../../../../sqlite/store";
import { graphFromMaps, indexFromMaps } from "../../../load";
import type { GraphData, LoadedIndex } from "../../../types";
import { project } from "../fixture";

export function aliasGraph(root: string, aliases: number): GraphData {
  const a = "export function foo() {}\nexport function other() {}\n";

  const b = [
    'import { foo } from "./a.js";',
    ...Array.from({ length: aliases }, (_, index) => `const v${index} = foo;`),
    ...Array.from({ length: aliases }, (_, index) => `v${index}();`),
    "",
  ].join("\n");

  fs.writeFileSync(path.join(root, "a.js"), a);
  fs.writeFileSync(path.join(root, "b.js"), b);
  const targetFacts = extractFacts(a, "a.js").facts;
  const consumers = extractFacts(b, "b.js").facts;

  const foo = targetFacts.find(
    (fact) => fact.role === "decl" && fact.name === "foo",
  )!;

  const variables = new Map(
    consumers
      .filter((fact) => fact.role === "decl")
      .map((fact) => [fact.name, fact]),
  );

  const origin = { file: "a.js", symbol: foo.symbol };

  for (const fact of consumers) {
    if (fact.role === "ref" && fact.name === "foo") fact.origin = origin;

    if (fact.role !== "call") continue;

    const binding = variables.get(fact.name);

    if (!binding) continue;

    fact.origin = origin;
    fact.binding = { file: "b.js", symbol: binding.symbol };
  }

  return project(
    {
      "a.js": { absPath: path.join(root, "a.js"), facts: targetFacts },
      "b.js": { absPath: path.join(root, "b.js"), facts: consumers },
    },
    root,
  );
}

export function mapsOf(graph: GraphData): RepoMaps {
  return {
    fileMap: graph.fileMap,
    factsMap: graph.factsMap,
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

export function sqlIndex(
  db: IndexDb,
  root: string,
  repos = ["app"],
): LoadedIndex {
  const graphs = repos.map((repo) => ({
    ...graphFromMaps(
      readFileSkeleton(db, repo),
      {},
      { root },
      repos.length > 1 ? { repo } : {},
    ),
    sql: { db, repo },
  }));

  return {
    ...indexFromMaps(graphs, {
      root,
      version: readPublication(db),
      roots: repos.map((name) => ({ name, path: root })),
    }),
    db,
  };
}

export function observeReads(db: IndexDb) {
  const prepare = db.prepare.bind(db);
  const plans = new Map<string, string[]>();
  let count = 0;

  db.prepare = ((sql: string) => {
    const statement = prepare(sql);

    for (const method of ["all", "get"] as const) {
      const execute = statement[method].bind(statement);

      const observed = (...args: unknown[]) => {
        count += 1;

        if (sql.includes("WITH targets") && !plans.has(sql)) {
          const rows = prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as {
            detail: string;
          }[];

          plans.set(
            sql,
            rows.map((row) => row.detail),
          );
        }

        return execute(...args);
      };

      if (method === "all") statement.all = observed as typeof statement.all;

      else statement.get = observed;
    }

    return statement;
  }) as typeof db.prepare;

  return { count: () => count, plans };
}
