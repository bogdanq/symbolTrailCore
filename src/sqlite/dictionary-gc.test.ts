/** Инкрементальная запись освобождает прежние адреса фактов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, readFactsMap } from "./store.ts";
import {
  FILE,
  REPETITIONS,
  MAX_STRINGS,
  fixture,
  plan,
  save,
  stringCount,
  identities,
  assertNeighbor,
} from "./test/dictionary.ts";

it("ограничивает словарь при повторных переименованиях и сохраняет адреса соседнего репозитория", () => {
  const db = openIndex(":memory:");
  const neighbor = fixture();

  try {
    save(
      db,
      "app",
      fixture(),
    );

    save(
      db,
      "other",
      neighbor,
    );

    const before = identities(db, "other");

    const shared = db
      .prepare("SELECT count(DISTINCT symbol_id) AS count FROM fact_data")
      .get() as { count: number };

    assert.equal(shared.count, 2);
    let largest = stringCount(db);
    let current = fixture();

    for (let version = 0; version < REPETITIONS; version += 1) {
      current = fixture(`renamed${version}`);

      save(
        db,
        "app",
        current,
        plan([FILE]),
      );

      largest = Math.max(largest, stringCount(db));
    }

    assert.ok(largest <= MAX_STRINGS, `словарь вырос до ${largest} строк`);
    assert.deepEqual(readFactsMap(db, "app"), current.factsMap);

    assertNeighbor(
      db,
      neighbor,
      before,
    );
  }

  finally {
    db.close();
  }
});

it("освобождает прежние origin, binding и overrides при обновлении только разрешения", () => {
  const db = openIndex(":memory:");

  try {
    save(
      db,
      "app",
      fixture(),
    );

    const before = identities(db, "app");
    let largest = stringCount(db);

    for (let version = 0; version < REPETITIONS; version += 1) {
      const current = fixture();
      const [target, use] = current.factsMap[FILE]!.facts;

      target!.overrides = `base${version}/method`;

      use!.origin = {
        file: `target${version}.ts`,
        symbol: `target${version}/function`,
        repo: "other",
      };

      use!.binding = {
        file: `binding${version}.ts`,
        symbol: `binding${version}/function`,
        repo: "other",
      };

      save(
        db,
        "app",
        current,
        plan([], [FILE]),
      );

      assert.deepEqual(readFactsMap(db, "app"), current.factsMap);
      largest = Math.max(largest, stringCount(db));
    }

    const cleared = fixture();
    const use = cleared.factsMap[FILE]!.facts[1]!;

    delete use.origin;
    delete use.binding;

    save(
      db,
      "app",
      cleared,
      plan([], [FILE]),
    );

    assert.ok(largest <= MAX_STRINGS, `словарь вырос до ${largest} строк`);
    assert.ok(stringCount(db) <= MAX_STRINGS);
    assert.deepEqual(identities(db, "app"), before);
    assert.deepEqual(readFactsMap(db, "app"), cleared.factsMap);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});
