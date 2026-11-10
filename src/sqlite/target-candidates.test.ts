/** SQLite сохраняет неоднозначность, идентичность библиотек и возможные использования. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  openIndex,
  readFactsMap,
  readLibs,
  readPublication,
  readResolutionDependencies,
  readWorldResolutionDependencies,
  sqlCandidateUsageCounts,
  sqlFactsByCandidate,
  sqlFactsByLibrary,
  sqlFactsByOrigin,
  sqlFactsOfFile,
  writeRepo,
} from "./store";
import {
  CANDIDATE_FILE,
  CANDIDATE_META,
  candidateMaps,
} from "./target-candidates.support";

it("восстанавливает кандидатов после перезапуска и отделяет их от точных связей", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fact-candidates-"));
  const database = path.join(directory, "index.sqlite");
  let db = openIndex(database);

  t.after(() => {
    db.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const maps = candidateMaps();

  writeRepo(
    db,
    "app",
    maps,
    CANDIDATE_META,
  );

  const publication = readPublication(db);
  db.close();
  db = openIndex(database);

  assert.equal(readPublication(db), publication);
  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);

  assert.deepEqual(
    sqlFactsOfFile({ db, repo: "app" }, CANDIDATE_FILE),
    maps.factsMap[CANDIDATE_FILE]!.facts,
  );

  assert.deepEqual(readLibs(db, "app"), maps.libs);

  assert.deepEqual(
    sqlFactsByOrigin(
      db,
      "app",
      "Left.run",
    ),
    [],
  );

  const possible = sqlFactsByCandidate(
    db,
    { kind: "indexed", repo: "app", file: "types.ts", symbol: "Left.run" },
    ["app"],
  );

  assert.deepEqual(
    possible.map((row) => row.fact.line),
    [1, 2],
  );

  assert.deepEqual(
    possible.map((row) => row.fact),
    maps.factsMap[CANDIDATE_FILE]!.facts.slice(0, 2),
  );

  for (const [index, card] of maps.libs!.entries()) {
    const rows = sqlFactsByCandidate(
      db,
      { kind: "library", card },
      ["app"],
    );

    assert.deepEqual(
      rows.map((row) => row.fact.line),
      index < 2 ? [1] : [],
    );

    assert.deepEqual(
      sqlFactsByLibrary(
        db,
        card,
        ["app"],
      ).map((row) => row.fact.line),
      index === 2 ? [3] : [],
    );
  }

  assert.deepEqual(
    sqlFactsByCandidate(
      db,
      {
        kind: "indexed",
        repo: "app",
        file: "wrong.ts",
        symbol: "Left.run",
      },
      ["app"],
    ),
    [],
  );
});

it("считает возможные использования пакетно и учитывает кандидатов в зависимостях", () => {
  const db = openIndex(":memory:");

  try {
    writeRepo(
      db,
      "app",
      candidateMaps(),
      CANDIDATE_META,
    );

    const target = { repo: "app", file: "types.ts", symbol: "Left.run" };
    const absent = { ...target, symbol: "absent" };

    const targets = Array.from({ length: 405 }, (_, index) => ({
      ...target,
      symbol: index === 0 ? target.symbol : `missing-${index}`,
    }));

    assert.deepEqual(
      sqlCandidateUsageCounts(
        db,
        [target, absent, target],
        ["app"],
      ),
      [
        { target, count: 2 },
        { target: absent, count: 0 },
      ],
    );

    const counts = sqlCandidateUsageCounts(
      db,
      targets,
      ["app"],
    );

    assert.equal(counts.length, 405);
    assert.equal(counts[0]?.count, 2);
    assert.ok(counts.slice(1).every((row) => row.count === 0));

    assert.deepEqual(
      sqlCandidateUsageCounts(
        db,
        [target],
        [],
      ),
      [{ target, count: 0 }],
    );

    assert.deepEqual(readResolutionDependencies(db, "app"), [
      { consumer: CANDIDATE_FILE, target: "types.ts" },
    ]);

    assert.deepEqual(readWorldResolutionDependencies(db), [
      {
        repo: "app",
        consumer: CANDIDATE_FILE,
        targetRepo: "app",
        target: "types.ts",
      },
      {
        repo: "app",
        consumer: CANDIDATE_FILE,
        targetRepo: "other",
        target: "types.ts",
      },
    ]);
  }

  finally {
    db.close();
  }
});
