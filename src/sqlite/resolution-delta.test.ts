/** Каждое сохраняемое поле разрешения участвует в точном сравнении дельты. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Fact } from "../code-index/fact-graph";
import { readFactsMap, readPublication } from "./store.ts";
import { CANDIDATE_FILE } from "./target-candidates.support.ts";
import { selectiveFixture } from "./test/selective-write.ts";

const origin = { file: "before.ts", symbol: "before", repo: "source" };
const binding = { file: "binding.ts", symbol: "binding", repo: "source" };
const provenance = { source: "import", target: "declaration" } as const;

const cases: [string, Partial<Fact>][] = [
  ["origin.file", { origin: { ...origin, file: "after.ts" } }],
  ["origin.symbol", { origin: { ...origin, symbol: "after" } }],
  ["origin.repo", { origin: { ...origin, repo: "neighbor" } }],
  ["likely", { likely: undefined }],
  ["overrides", { overrides: "after" }],
  ["lib", { lib: { pkg: "outside", name: "run", i: 0 } }],
  [
    "originResolution.source",
    {
      originResolution: { ...provenance, source: "typescript" },
    },
  ],
  [
    "originResolution.target",
    {
      originResolution: { ...provenance, target: "binding" },
    },
  ],
  ["binding.file", { binding: { ...binding, file: "after.ts" } }],
  ["binding.symbol", { binding: { ...binding, symbol: "after" } }],
  ["binding.repo", { binding: { ...binding, repo: "neighbor" } }],
];

for (const [name, patch] of cases) {
  it(`обновляет только изменившийся факт при смене ${name}`, (t) => {
    const { db, maps, save } = selectiveFixture(t);
    const bucket = maps.factsMap[CANDIDATE_FILE];
    assert.ok(bucket);
    const fact = bucket.facts[name === "lib" ? 2 : 0];
    assert.ok(fact);

    if (name !== "lib") {
      Object.assign(fact, {
        origin,
        binding,
        originResolution: provenance,
        overrides: "before",
        likely: "imported",
      });

      save();
    }

    db.exec("DELETE FROM writes");
    Object.assign(fact, patch);

    if (name === "likely") delete fact.likely;

    save();

    assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);

    assert.deepEqual(db.prepare("SELECT * FROM writes").all(), [
      { table_name: "fact_data", operation: "UPDATE" },
    ]);

    db.exec("DELETE FROM writes");

    save();

    assert.deepEqual(db.prepare("SELECT * FROM writes").all(), []);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  });
}

it("изменяет метаданные кандидатов без повторной записи их адресов", (t) => {
  const { db, maps, save } = selectiveFixture(t);
  const bucket = maps.factsMap[CANDIDATE_FILE];
  assert.ok(bucket);
  const fact = bucket.facts[0];
  assert.ok(fact?.targetCandidates);
  fact.targetCandidates.reason = "intersection";

  save();

  fact.targetCandidates.complete = false;

  save();

  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);

  assert.deepEqual(db.prepare("SELECT * FROM writes").all(), [
    { table_name: "fact_data", operation: "UPDATE" },
    { table_name: "fact_data", operation: "UPDATE" },
  ]);
});

it("откатывает частичную дельту при нарушении идентичности следующего факта", (t) => {
  const { db, maps, save } = selectiveFixture(t);
  const before = readFactsMap(db, "app");
  const publication = readPublication(db);
  const bucket = maps.factsMap[CANDIDATE_FILE];
  assert.ok(bucket);
  const [first, second] = bucket.facts;
  assert.ok(first && second);
  first.origin = origin;
  second.symbol = "unexpected";

  assert.throws(save, /resolution-only identity changed/);
  assert.equal(readPublication(db), publication);
  assert.deepEqual(readFactsMap(db, "app"), before);
  assert.deepEqual(db.prepare("SELECT * FROM writes").all(), []);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});
