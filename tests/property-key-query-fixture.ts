import assert from "node:assert/strict";
import { runCardTool } from "../src/mcp-graph/dispatch.ts";
import { findCard } from "../src/mcp-graph/facts-query/card";
import { graphFromMaps, indexFromMaps } from "../src/mcp-graph/load.ts";
import type { GraphData, LoadedIndex } from "../src/mcp-graph/types.ts";
import {
  readFactsMap,
  sqlFactsByOrigin,
  type IndexDb,
  type RepoSnapshot,
} from "../src/sqlite/store.ts";
import {
  CONTRACT,
  propertyKeys,
  type Fixture,
} from "./property-key-fixture.ts";

export const FIND_ARGS = {
  file: CONTRACT,
  name: "handler",
  line: 2,
  column: 3,
  raw: true,
};

export const CONTEXT_ARGS = {
  file: CONTRACT,
  symbol: "handler",
  line: 2,
  direction: "incoming",
};

export function querySources(
  input: Fixture,
  snapshot: RepoSnapshot,
  db: IndexDb,
) {
  const maps = graphFromMaps(
    snapshot.fileMap,
    snapshot.factsMap,
    { root: input.root },
  );

  const sql = graphFromMaps(
    snapshot.fileMap,
    {},
    { root: input.root },
  );

  sql.sql = { db, repo: "app" };
  const meta = { root: input.root, roots: [{ name: "app", path: input.root }] };
  const mapsIndex = indexFromMaps([maps], meta);
  const sqlIndex = indexFromMaps([sql], meta);
  sqlIndex.db = db;

  return { maps, sql, mapsIndex, sqlIndex };
}

export async function assertFindParity(maps: GraphData, sql: GraphData) {
  const coldStart = performance.now();
  const expected = await findCard(maps, FIND_ARGS);
  const text = await findCard(sql, FIND_ARGS);
  const coldMs = performance.now() - coldStart;
  const repeatedStart = performance.now();
  assert.equal(await findCard(sql, FIND_ARGS), text);
  const repeatedMs = performance.now() - repeatedStart;
  assert.equal(text, expected);
  assert.match(text, /contract\.ts:2:3 decl handler/);

  return { text, coldMs, repeatedMs };
}

export async function assertContextParity(
  maps: LoadedIndex,
  sql: LoadedIndex,
  snapshot: RepoSnapshot,
) {
  const args = { queries: [CONTEXT_ARGS] };

  const expected = await runCardTool(
    maps,
    "context",
    args,
  );

  const coldStart = performance.now();

  const text = await runCardTool(
    sql,
    "context",
    args,
  );

  const coldMs = performance.now() - coldStart;
  const repeatedStart = performance.now();

  assert.equal(
    await runCardTool(
      sql,
      "context",
      args,
    ),
    text,
  );

  const repeatedMs = performance.now() - repeatedStart;
  assert.equal(text, expected);
  assert.match(text, /^incoming 4$/m);
  assert.match(text, /^ key handler · /m);

  assert.deepEqual(
    [...text.matchAll(/\b\d+@\d+\b/g)].map((match) => match[0]).sort(),
    propertyKeys(snapshot.factsMap)
      .map((key) => `${key.line}@${key.name_start}`)
      .sort(),
  );

  return { text, coldMs, repeatedMs };
}

export function assertOriginIndex(
  db: IndexDb,
  snapshot: RepoSnapshot,
): string[] {
  assert.deepEqual(readFactsMap(db, "app"), snapshot.factsMap);

  const declaration = snapshot.factsMap[CONTRACT]?.facts.find(
    (fact) => fact.role === "decl" && fact.name === "handler",
  );

  assert.ok(declaration);

  const plan = db
    .prepare<[string, string], { detail: string }>(
      `
    EXPLAIN QUERY PLAN SELECT id FROM fact_data
    WHERE origin_home = ? AND origin_symbol_id = (
      SELECT id FROM fact_string WHERE value = ?
    )
  `,
    )
    .all("app", declaration.symbol)
    .map((row) => row.detail);

  assert.match(plan.join("\n"), /USING INDEX fact_origin/);

  assert.deepEqual(
    sqlFactsByOrigin(
      db,
      "app",
      declaration.symbol,
    ).map((row) => row.fact),
    propertyKeys(snapshot.factsMap),
  );

  return plan;
}
