/** Повторные использования сохраняют общие адреса через числовые ссылки. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, readFactsMap, writeRepo } from "./store";
import {
  CANDIDATE_FILE,
  CANDIDATE_META,
  candidateMaps,
} from "./target-candidates.support";

it("много использований разделяют один адрес кандидата и хранят только числовые ссылки", () => {
  const db = openIndex(":memory:");

  try {
    const maps = candidateMaps();
    const original = maps.factsMap[CANDIDATE_FILE]!.facts[0]!;
    const indexed = original.targetCandidates!.targets[0]!;
    assert.equal(indexed.kind, "indexed");

    if (indexed.kind !== "indexed") return;

    indexed.symbol = `types.ts/${"long-owner/".repeat(400)}run`;

    original.targetCandidates!.targets = [
      indexed,
      { kind: "library", lib: { pkg: "outside", name: "run", i: 0 } },
    ];

    maps.factsMap[CANDIDATE_FILE]!.facts = Array.from(
      { length: 400 },
      (_, index) => ({
        ...original,
        symbol: `entry.ts/${index}/run/call`,
        line: index + 1,
      }),
    );

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    assert.deepEqual(
      db.prepare("SELECT COUNT(*) AS count FROM candidate_target").get(),
      { count: 2 },
    );

    assert.deepEqual(
      db.prepare("SELECT COUNT(*) AS count FROM fact_target_candidates").get(),
      { count: 800 },
    );

    assert.deepEqual(
      db
        .prepare(
          "SELECT COUNT(*) AS count FROM candidate_target WHERE target_symbol = ?",
        )
        .get(indexed.symbol),
      { count: 1 },
    );

    const columns = db
      .prepare("PRAGMA table_info(fact_target_candidates)")
      .all() as { name: string; type: string }[];

    assert.deepEqual(
      columns.map((column) => column.type),
      ["INTEGER", "INTEGER", "INTEGER"],
    );

    assert.equal(readFactsMap(db, "app")[CANDIDATE_FILE]?.facts.length, 400);

    maps.fileMap = {};
    maps.factsMap = {};

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
      {
        files: [],
        edges: [],
        exports: [],
        blame: [],
      },
    );

    assert.deepEqual(db.prepare("SELECT * FROM candidate_target").all(), []);
  }

  finally {
    db.close();
  }
});
