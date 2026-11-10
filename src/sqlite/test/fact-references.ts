/** Общие адреса и наблюдение за обновлениями счётчиков в публичных записях. */
import assert from "node:assert/strict";
import type { Fact } from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import type { RepoMaps } from "../store.ts";

export const FILE = "a.ts";
export const SHARED_ADDRESS = "shared-address";
export const FACT_COUNT = 100;
export const META = { root: "/app", at: "test", configuration: {} };

export function sharedReferences(
  count = FACT_COUNT,
  address = SHARED_ADDRESS,
): RepoMaps {
  const facts: Fact[] = Array.from({ length: count }, (_, index) => ({
    role: "call",
    name: "invoke",
    symbol: address,
    line: index + 1,
    inFunction: address,
    inClass: address,
    parent: address,
    origin: { file: address, symbol: address },
    overrides: address,
    binding: { file: address, symbol: address },
  }));

  return {
    fileMap: {
      [FILE]: {
        id: FILE,
        absPath: `/app/${FILE}`,
        out: [],
        in: [],
        exports: {},
      },
    },
    factsMap: { [FILE]: { facts } },
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

export function observeReferenceUpdates(db: IndexDb): void {
  db.exec(`
    CREATE TEMP TABLE reference_updates (id INTEGER NOT NULL);
    CREATE TEMP TRIGGER observe_reference_update
    AFTER UPDATE OF refs ON main.fact_string BEGIN
      INSERT INTO reference_updates(id) VALUES (NEW.id);
    END;
  `);
}

export function assertReferences(
  db: IndexDb,
  value: string,
  refs: number,
): void {
  assert.deepEqual(
    db.prepare("SELECT refs FROM fact_string WHERE value = ?").get(value),
    { refs },
  );
}
