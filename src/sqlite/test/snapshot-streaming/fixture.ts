/** Размеры фикстур заставляют чтение пройти полный и хвостовой пакеты. */
import assert from "node:assert/strict";
import type { Fact } from "../../../code-index/fact-graph";
import type { IndexDb, RepoMaps } from "../../store.ts";
import {
  CANDIDATE_FILE,
  candidateMaps,
} from "../../target-candidates.support.ts";

export const BULK_FACT_COUNT = 40_000;
export const RECOVERY_FACT_COUNT = 1100;
const MULTI_BATCH_FACT_COUNT = 2400;
const LARGE_SKIP_COUNT = 501;

export function largeSkipFiles(): string[] {
  return Array.from(
    { length: LARGE_SKIP_COUNT },
    (_, index) => `skip-${index}.ts`,
  );
}

export function assertNoTemporaryTables(db: IndexDb): void {
  assert.deepEqual(
    db
      .prepare("SELECT name FROM sqlite_temp_master WHERE type = 'table'")
      .all(),
    [],
  );
}

function snapshotFacts(maps: RepoMaps): { facts: Fact[] } {
  const file = maps.factsMap[CANDIDATE_FILE];
  assert.ok(file, "Фикстура должна содержать файл с кандидатами");

  return file;
}

export function bulkSnapshot(): RepoMaps {
  const maps = candidateMaps();

  snapshotFacts(maps).facts = Array.from(
    { length: BULK_FACT_COUNT },
    (_, index): Fact => ({
      role: "call",
      name: "run",
      symbol: `entry.ts/${index}/run/call`,
      line: index + 1,
    }),
  );

  maps.libs = [];

  return maps;
}

export function multiBatchSnapshot(): { maps: RepoMaps; declaration: Fact } {
  const maps = candidateMaps();
  const file = snapshotFacts(maps);
  const originals = file.facts;

  const declaration: Fact = {
    role: "decl",
    name: "entry",
    symbol: "entry.ts///entry/function",
    declKind: "function",
    line: 1,
  };

  file.facts = [
    declaration,
    ...Array.from({ length: MULTI_BATCH_FACT_COUNT }, (_, index) => {
      const original = originals[index % originals.length];
      assert.ok(original, "Фикстура должна содержать кандидатов и библиотеку");

      return {
        ...original,
        symbol: `entry.ts/${index}/run`,
        line: index + 2,
      };
    }),
  ];

  return { maps, declaration };
}

export function recoverySnapshot(): RepoMaps {
  const maps = candidateMaps();
  const file = snapshotFacts(maps);
  const original = file.facts[0];
  assert.ok(original, "Фикстура должна содержать факт с кандидатами");

  file.facts = Array.from({ length: RECOVERY_FACT_COUNT }, (_, index) => ({
    ...original,
    symbol: `entry.ts/${index}/run/call`,
    line: index + 1,
  }));

  return maps;
}
