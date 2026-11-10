/** Граф для адресных SQL-планов и набор чтений через публичный фасад. */
import {
  decl,
  fact,
  project,
} from "../../mcp-graph/facts-query/card/fixture.ts";
import {
  sqlCallableDeclsBySymbols,
  sqlDeclBySymbol,
  sqlDeclarations,
  sqlFactsByBinding,
  sqlFactsByOrigin,
  sqlFactsByOverrides,
  sqlFactsByParent,
  sqlNamesBySymbols,
  type IndexDb,
  type RepoMaps,
} from "../store.ts";

export function planFixture(): {
  maps: RepoMaps;
  symbol: string;
  typeSymbol: string;
} {
  const target = decl(
    "a.ts",
    "target",
    1,
  );

  const call = fact(
    "a.ts",
    "call",
    "target",
    2,
    {
      parent: target.symbol,
      inFunction: target.symbol,
      inClass: "a.ts///Host/class",
      origin: { file: "a.ts", symbol: target.symbol },
      binding: { file: "a.ts", symbol: target.symbol },
    },
  );

  const derived = decl(
    "a.ts",
    "derived",
    3,
    { overrides: target.symbol },
  );

  const host = decl(
    "a.ts",
    "Host",
    4,
    { declKind: "class" },
  );

  const member = decl(
    "a.ts",
    "save",
    5,
    { declKind: "method", parent: host.symbol },
  );

  const typeUse = fact(
    "a.ts",
    "type",
    "Host",
    6,
    {
      parent: target.symbol,
      origin: { file: "a.ts", symbol: host.symbol },
    },
  );

  const noise = Array.from({ length: 64 }, (_, index) =>
    decl(
      "a.ts",
      `noise${index}`,
      index + 7,
    ),
  );

  const graph = project({
    "a.ts": [target, call, derived, host, member, typeUse, ...noise],
  });

  return {
    symbol: target.symbol,
    typeSymbol: host.symbol,
    maps: {
      fileMap: graph.fileMap,
      factsMap: graph.factsMap,
      gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
      issueMap: { issues: {}, commit_issue: {} },
      chunkMap: { chunks: [] },
    },
  };
}

export function queryPlan(
  db: IndexDb,
  sql: string,
  parameters: unknown[] = [],
): string[] {
  const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...parameters) as {
    detail: string;
  }[];

  return rows.map((row) => row.detail);
}

export const READ_INDEX_FIELDS = {
  fact_origin: "origin_symbol_id",
  fact_binding: "binding_symbol_id",
  fact_parent: "parent_id",
  fact_overrides: "overrides_id",
  fact_symbol_role: "symbol_id",
} as const;

export function addressReadCases(
  db: IndexDb,
  symbol: string,
): {
  index: keyof typeof READ_INDEX_FIELDS;
  run: () => unknown;
  parameters: string[];
}[] {
  return [
    {
      index: "fact_origin",
      run: () =>
        sqlFactsByOrigin(
          db,
          "app",
          symbol,
        ),
      parameters: ["app", symbol],
    },
    {
      index: "fact_binding",
      run: () =>
        sqlFactsByBinding(
          db,
          "app",
          symbol,
        ),
      parameters: ["app", symbol],
    },
    {
      index: "fact_parent",
      run: () => sqlFactsByParent({ db, repo: "app" }, symbol),
      parameters: ["app", symbol],
    },
    {
      index: "fact_overrides",
      run: () =>
        sqlFactsByOverrides(
          db,
          symbol,
          "app",
          false,
        ),
      parameters: [symbol, "app"],
    },
    {
      index: "fact_symbol_role",
      run: () =>
        sqlDeclBySymbol(
          { db, repo: "app" },
          "a.ts",
          symbol,
        ),
      parameters: ["app", "a.ts", symbol],
    },
    {
      index: "fact_symbol_role",
      run: () => sqlDeclarations(db, [{ repo: "app", file: "a.ts", symbol }]),
      parameters: ["app", "a.ts", symbol],
    },
    {
      index: "fact_symbol_role",
      run: () => sqlCallableDeclsBySymbols(db, [{ repo: "app", symbol }]),
      parameters: ["app", symbol],
    },
    {
      index: "fact_symbol_role",
      run: () => sqlNamesBySymbols(db, [{ repo: "app", file: "a.ts", symbol }]),
      parameters: ["app", "a.ts", symbol],
    },
  ];
}
