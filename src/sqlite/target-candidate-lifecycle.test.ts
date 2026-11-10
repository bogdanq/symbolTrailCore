/** Обновление и удаление целей атомарно сохраняет оставшуюся неопределённость. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readFactsMap,
  readLibs,
  readPublication,
  removeUnselectedRepos,
  sqlFactsByOrigin,
  writeRepo,
} from "./store";
import {
  CANDIDATE_FILE,
  CANDIDATE_META,
  candidateMaps,
} from "./target-candidates.support";

it("заменяет кандидатов при resolution-only записи с сохранением id и очищает карточки", () => {
  const db = openIndex(":memory:");

  try {
    const maps = candidateMaps();

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    const identities = db.prepare("SELECT id FROM fact_data ORDER BY id").all();
    const first = maps.factsMap[CANDIDATE_FILE]!.facts[0]!;
    const second = maps.factsMap[CANDIDATE_FILE]!.facts[1]!;
    delete first.targetCandidates;
    delete second.targetCandidates;
    first.origin = { file: "types.ts", symbol: "Left.run" };

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
      {
        files: [],
        resolve: [CANDIDATE_FILE],
        edges: [],
        exports: [],
        blame: [],
      },
    );

    assert.deepEqual(
      db.prepare("SELECT id FROM fact_data ORDER BY id").all(),
      identities,
    );

    assert.deepEqual(
      db.prepare("SELECT * FROM fact_target_candidates").all(),
      [],
    );

    assert.deepEqual(readLibs(db, "app"), [maps.libs![2]]);

    assert.equal(
      sqlFactsByOrigin(
        db,
        "app",
        "Left.run",
      ).length,
      1,
    );

    assert.equal(
      readFactsMap(db, "app")[CANDIDATE_FILE]?.facts[0]?.targetCandidates,
      undefined,
    );

    maps.fileMap = {};
    maps.factsMap = {};

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
      {
        files: [],
        resolve: [],
        edges: [],
        exports: [],
        blame: [],
      },
    );

    assert.deepEqual(readLibs(db, "app"), []);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});

it("откатывает неразрешимую библиотечную ссылку и каскадно удаляет прежние кандидаты", () => {
  const db = openIndex(":memory:");

  try {
    const maps = candidateMaps();

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    const before = readFactsMap(db, "app");
    const publication = readPublication(db);
    const invalid = structuredClone(maps);

    const candidate =
      invalid.factsMap[CANDIDATE_FILE]!.facts[0]!.targetCandidates!;

    candidate.targets = [
      { kind: "library", lib: { pkg: "missing", name: "run", i: 0 } },
    ];

    assert.throws(
      () =>
        writeRepo(
          db,
          "app",
          invalid,
          CANDIDATE_META,
          {
            files: [],
            resolve: [CANDIDATE_FILE],
            edges: [],
            exports: [],
            blame: [],
          },
        ),
      /Не найдена карточка библиотечного кандидата/,
    );

    assert.equal(readPublication(db), publication);
    assert.deepEqual(readFactsMap(db, "app"), before);

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    assert.deepEqual(readFactsMap(db, "app"), before);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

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

    assert.deepEqual(
      db.prepare("SELECT * FROM fact_target_candidates").all(),
      [],
    );

    assert.deepEqual(readLibs(db, "app"), []);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});

it("удаление соседнего репозитория сохраняет оставшихся кандидатов с неполным разрешением", () => {
  const db = openIndex(":memory:");

  try {
    const maps = candidateMaps();
    const other = { ...candidateMaps(), fileMap: {}, factsMap: {}, libs: [] };

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    writeRepo(
      db,
      "other",
      other,
      { ...CANDIDATE_META, root: "/other" },
    );

    assert.deepEqual(removeUnselectedRepos(db, ["app"]), ["other"]);

    const restored = readFactsMap(db, "app")[CANDIDATE_FILE]?.facts[0];
    const expected = structuredClone(maps.factsMap[CANDIDATE_FILE]!.facts[0]!);
    expected.targetCandidates!.complete = false;
    expected.targetCandidates!.targets.splice(1, 1);

    assert.deepEqual(restored, expected);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});
