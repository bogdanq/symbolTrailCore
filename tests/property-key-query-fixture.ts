import assert from "node:assert/strict";
import { callersCard, findCard } from "../src/mcp-graph/facts-query/card";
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

export const CALLER_ARGS = { file: CONTRACT, symbol: "handler", line: 2 };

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

export async function assertCallerParity(maps: LoadedIndex, sql: LoadedIndex) {
  const expected = await callersCard(maps, CALLER_ARGS);
  const coldStart = performance.now();
  const text = await callersCard(sql, CALLER_ARGS);
  const coldMs = performance.now() - coldStart;
  const repeatedStart = performance.now();
  assert.equal(await callersCard(sql, CALLER_ARGS), text);
  const repeatedMs = performance.now() - repeatedStart;
  assert.equal(text, expected);
  assert.match(text, /callers 4 · 1 files/);
  assert.match(text, /^key 4$/m);

  for (const coordinate of ["3:27", "6:11", "6:43", "7:35"]) {
    assert.ok(text.includes(coordinate), text);
  }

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
