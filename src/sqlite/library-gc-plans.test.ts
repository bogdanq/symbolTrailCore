/** Очистка библиотек вычисляет живые ссылки один раз для всего репозитория. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, readFactsMap, readLibs, writeRepo } from "./store.ts";
import { queryPlan } from "./test/address-plans.ts";
import { observeLibraryCleanup } from "./test/library-gc.ts";
import {
  CANDIDATE_FILE,
  CANDIDATE_META,
  candidateMaps,
} from "./target-candidates.support.ts";

it("очищает библиотеки инкремента без повторного обхода фактов для каждой карточки", () => {
  const db = openIndex(":memory:");

  try {
    const maps = candidateMaps();
    const neighbor = candidateMaps();

    writeRepo(
      db,
      "app",
      maps,
      CANDIDATE_META,
    );

    writeRepo(
      db,
      "neighbor",
      neighbor,
      { ...CANDIDATE_META, root: "/neighbor" },
    );

    const bucket = maps.factsMap[CANDIDATE_FILE];
    assert.ok(bucket);
    const direct = bucket.facts[2];
    assert.ok(direct);
    assert.ok(maps.libs);
    delete direct.lib;

    const cleanups = observeLibraryCleanup(db, () => {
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
    });

    assert.deepEqual(readLibs(db, "app"), maps.libs.slice(0, 2));
    assert.deepEqual(readLibs(db, "neighbor"), neighbor.libs);

    assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);

    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(cleanups.length, 1);
    const [cleanup] = cleanups;
    assert.ok(cleanup);

    const plan = queryPlan(
      db,
      cleanup.sql,
      cleanup.parameters,
    );

    assert.ok(
      plan.every((step) => !step.includes("CORRELATED")),
      plan.join("\n"),
    );

    assert.ok(
      plan.some((step) => step.includes("fact_lib")),
      plan.join("\n"),
    );
  }

  finally {
    db.close();
  }
});
