/** Инкремент сохраняет одинаковые слои без повторных физических изменений. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { readFactsMap, readFileSkeleton, readPublication } from "./store.ts";
import { CANDIDATE_FILE } from "./target-candidates.support.ts";
import { selectiveFixture } from "./test/selective-write.ts";

const LARGE_ID_OFFSET = BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1);
const LARGE_LIBRARY_ID = LARGE_ID_OFFSET + BigInt(1);

it("повторное разрешение не переписывает прежние факты, кандидатов и связи", (t) => {
  const { db, maps, save } = selectiveFixture(t);
  const publication = readPublication(db);

  save();

  assert.deepEqual(db.prepare("SELECT * FROM writes").all(), []);
  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);
  assert.notEqual(readPublication(db), publication);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

it("замечает перестановку и удаление кандидатов при прежних полях разрешения", (t) => {
  const { db, maps, save } = selectiveFixture(t);
  const bucket = maps.factsMap[CANDIDATE_FILE];
  assert.ok(bucket);
  const first = bucket.facts[0];
  assert.ok(first?.targetCandidates);
  const [left, right, ...rest] = first.targetCandidates.targets;
  assert.ok(left && right);
  first.targetCandidates.targets = [right, left, ...rest];

  save();

  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);

  assert.deepEqual(
    db.prepare("SELECT * FROM writes WHERE table_name = 'fact_data'").all(),
    [],
  );

  first.targetCandidates.targets = first.targetCandidates.targets.filter(
    (target) => target !== left,
  );

  save();

  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

it("сравнивает строки спецификаторов, порядок, внешние цели и смещения экспортов", (t) => {
  const { db, maps, node, save } = selectiveFixture(t);
  const edge = node.out[0];
  const site = node.exports.run;
  assert.ok(edge?.nameLine);
  assert.ok(site);
  edge.nameLine.Left = 3;
  edge.specifiers.reverse();
  edge.repo = "neighbor";
  site.offset = 17;

  save();

  const stored = readFileSkeleton(db, "app")[CANDIDATE_FILE];
  assert.ok(stored);
  assert.deepEqual(stored.out, node.out);
  assert.deepEqual(stored.exports, node.exports);
  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);
  db.exec("DELETE FROM writes");

  save();

  assert.deepEqual(db.prepare("SELECT * FROM writes").all(), []);
});

it("сравнивает библиотечные и кандидатные ID за пределами безопасного Number", (t) => {
  const { db, maps, save } = selectiveFixture(t);

  db.exec(`
    PRAGMA defer_foreign_keys = ON;
    BEGIN IMMEDIATE;
    UPDATE fact_target_candidates SET target_id = target_id + ${LARGE_ID_OFFSET};
    UPDATE candidate_target SET id = id + ${LARGE_ID_OFFSET};
    UPDATE lib SET id = ${LARGE_LIBRARY_ID} WHERE version = '2.0.0';
    UPDATE fact_data SET lib_id = ${LARGE_LIBRARY_ID} WHERE line = 3;
    COMMIT;
    DELETE FROM writes;
  `);

  save();

  assert.deepEqual(db.prepare("SELECT * FROM writes").all(), []);
  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

it("точно сравнивает Unicode и управляющие символы в адресах", (t) => {
  const { db, maps, save } = selectiveFixture(t);
  const bucket = maps.factsMap[CANDIDATE_FILE];
  assert.ok(bucket);
  const fact = bucket.facts[0];
  assert.ok(fact);

  for (const value of [
    "папка/😀",
    "\u0000\b\t\n\f\r\u001f",
    '"\\\u2028\u2029',
  ]) {
    fact.origin = { file: value, symbol: value, repo: value };
    fact.binding = { file: value, symbol: value, repo: value };
    fact.overrides = value;

    save();

    db.exec("DELETE FROM writes");

    save();

    assert.deepEqual(db.prepare("SELECT * FROM writes").all(), []);
    assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);
  }
});
