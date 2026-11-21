/** Некорректные кандидаты отклоняются до публикации, большие ID сохраняются точно. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { FactValidationError } from "./errors";
import { openIndex, readFactsMap, readPublication, writeRepo } from "./store";
import type { IndexDb } from "./open";
import {
  CANDIDATE_FILE,
  CANDIDATE_META,
  candidateMaps,
} from "./target-candidates.support";

const invalidCandidates: unknown[] = [
  { reason: "union", complete: 0, targets: [] },
  { reason: "unknown", complete: true, targets: [] },
  { reason: "union", complete: true, targets: null },
  {
    reason: "union",
    complete: true,
    targets: [{ kind: "indexed", file: "", symbol: "run", target: "binding" }],
  },
  {
    reason: "union",
    complete: true,
    targets: [
      { kind: "library", lib: { pkg: "outside", name: "run", i: "0" } },
    ],
  },
];

const resolutionPlan = {
  files: [],
  resolve: [CANDIDATE_FILE],
  edges: [],
  exports: [],
  blame: [],
};

it("отклоняет неверные поля кандидатов доменной ошибкой и сохраняет публикацию", () => {
  const db = openIndex(":memory:");

  try {
    const maps = candidateMaps();

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    const publication = readPublication(db);
    const before = readFactsMap(db, "app");

    for (const targetCandidates of invalidCandidates) {
      const invalid = structuredClone(maps);
      const first = invalid.factsMap[CANDIDATE_FILE]?.facts[0];
      assert.ok(first);
      Object.assign(first, { targetCandidates });

      assert.throws(
        () =>
          writeRepo(
            db,
            "app",
            invalid,
            CANDIDATE_META,
          ),
        FactValidationError,
      );

      assert.equal(readPublication(db), publication);
      assert.deepEqual(readFactsMap(db, "app"), before);
    }
  }

  finally {
    db.close();
  }
});

function seedLargeTargetIds(db: IndexDb): bigint {
  const boundary = BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1);

  db.prepare("INSERT INTO lib (id, repo, pkg, name) VALUES (?, ?, ?, ?)").run(
    boundary,
    "app",
    "sentinel",
    "unused",
  );

  db.prepare(
    `INSERT INTO candidate_target (
    id, kind, target_repo, target_file, target_symbol, target_category
  ) VALUES (?, 'indexed', 'app', 'sentinel.ts', 'unused', 'binding')`,
  ).run(boundary);

  return boundary;
}

it("не округляет ID библиотек и адресов кандидатов выше MAX_SAFE_INTEGER", () => {
  const db = openIndex(":memory:");

  try {
    const maps = candidateMaps();

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    const boundary = seedLargeTargetIds(db);
    const first = maps.factsMap[CANDIDATE_FILE]?.facts[0];
    assert.ok(first?.targetCandidates);
    const index = maps.libs?.length;
    assert.ok(index != null);
    maps.libs?.push({ pkg: "new-library", name: "run" });

    first.targetCandidates.targets = [
      { kind: "library", lib: { pkg: "new-library", name: "run", i: index } },
    ];

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
      resolutionPlan,
    );

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
      resolutionPlan,
    );

    const target = db
      .prepare(
        `SELECT t.id, t.lib_id FROM fact_target_candidates c
      JOIN candidate_target t ON t.id = c.target_id
      JOIN lib l ON l.id = t.lib_id WHERE l.pkg = 'new-library'`,
      )
      .safeIntegers()
      .get();

    assert.deepEqual(target, {
      id: boundary + BigInt(1),
      lib_id: boundary + BigInt(1),
    });

    assert.deepEqual(
      readFactsMap(db, "app")[CANDIDATE_FILE]?.facts[0]?.targetCandidates,
      {
        reason: "union",
        complete: true,
        targets: [
          { kind: "library", lib: { pkg: "new-library", name: "run", i: 0 } },
        ],
      },
    );
  }

  finally {
    db.close();
  }
});
