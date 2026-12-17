import assert from "node:assert/strict";
import { it } from "node:test";
import {
  openIndex,
  readFactsMap,
  readPublication,
  removeUnselectedRepos,
  sqlFactsByInitializedBy,
  sqlRelatedFacts,
  writeRepo,
  type IndexDb,
} from "./store.ts";
import { planFixture } from "./test/address-plans.ts";
import { assertReferences, META } from "./test/fact-references.ts";

const FILE = "a.ts";

const RESOLVE_ONLY = {
  files: [],
  resolve: [FILE],
  edges: [],
  exports: [],
  blame: [],
};

function fixture() {
  const { maps, symbol } = planFixture();
  const facts = maps.factsMap[FILE]?.facts;
  assert.ok(facts);

  const result = facts.find((fact) => fact.initializedBy === symbol);

  assert.ok(result);

  return { maps, symbol, result, facts };
}

function checkResults(
  db: IndexDb,
  symbol: string,
  expected: Record<string, string[]>,
) {
  const targets = Object.keys(expected).map((repo) => ({ repo, symbol }));

  const groups = sqlRelatedFacts(
    db,
    targets,
    true,
  );

  assert.deepEqual(
    groups.map((group) => group.target),
    targets,
  );

  for (const { target, initializedBy } of groups) {
    assert.deepEqual(
      initializedBy.map((row) => row.repo),
      expected[target.repo],
    );

    assert.deepEqual(
      sqlFactsByInitializedBy(
        db,
        target.repo,
        symbol,
      ),
      initializedBy,
    );
  }
}

it("разделяет получателей по снимкам и обновляет цель без замены файла", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const { maps, symbol, result } = fixture();

  const check = (expected: Record<string, string[]>) => {
    checkResults(
      db,
      symbol,
      expected,
    );

    assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);
  };

  for (const repo of ["app", "lib"]) {
    writeRepo(
      db,
      repo,
      maps,
      META,
    );
  }

  check({ app: ["app"], lib: ["lib"] });

  const before = readPublication(db);
  result.initializedByRepo = "lib";

  writeRepo(
    db,
    "app",
    maps,
    META,
    RESOLVE_ONLY,
  );

  assert.notEqual(readPublication(db), before);
  check({ app: [], lib: ["app", "lib"] });
  removeUnselectedRepos(db, ["app"]);
  delete result.initializedBy;
  delete result.initializedByRepo;
  check({ app: [], lib: [] });

  // Остались сама функция, вызов, переопределение и родитель ссылки на тип.
  assertReferences(
    db,
    symbol,
    4,
  );
});

for (const plan of [null, RESOLVE_ONLY]) {
  const mode = plan ? "обновление связей" : "полную запись";

  it(`откатывает ${mode} при нарушении ограничений initializedBy`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());
    const { maps, facts, result, symbol } = fixture();

    writeRepo(
      db,
      "app",
      maps,
      META,
    );

    const publication = readPublication(db);
    const original = readFactsMap(db, "app");

    const checkRollback = () => {
      assert.throws(
        () =>
          writeRepo(
            db,
            "app",
            maps,
            META,
            plan,
          ),
        /CHECK constraint failed: initialized_by/,
      );

      assert.equal(readPublication(db), publication);
      assert.deepEqual(readFactsMap(db, "app"), original);
    };

    result.initializedByRepo = "lib";
    delete result.initializedBy;
    checkRollback();

    result.initializedBy = symbol;

    const call = facts.find((fact) => fact.role === "call");

    assert.ok(call);
    call.initializedBy = symbol;
    checkRollback();
  });
}
