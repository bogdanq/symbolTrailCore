/** Удаление и полная замена освобождают адреса, сохраняя соседние репозитории. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { fact } from "../mcp-graph/facts-query/card/fixture.ts";
import {
  openIndex,
  readFactsMap,
  removeUnselectedRepos,
  writeRepo,
} from "./store.ts";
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
import { storageFixture, renamedStorageFixture } from "./test/storage.ts";

it("каскадное удаление файлов ограничивает словарь и сохраняет соседний репозиторий", () => {
  const db = openIndex(":memory:");
  const neighbor = fixture();
  const empty = fixture();

  empty.fileMap = {};
  empty.factsMap = {};

  try {
    save(
      db,
      "other",
      neighbor,
    );

    save(
      db,
      "app",
      empty,
    );

    const before = identities(db, "other");
    let largest = stringCount(db);

    for (let version = 0; version < REPETITIONS; version += 1) {
      const file = `file${version}.ts`;

      save(
        db,
        "app",
        fixture(`name${version}`, file),
        plan([file]),
      );

      save(
        db,
        "app",
        empty,
        plan([]),
      );

      largest = Math.max(largest, stringCount(db));
    }

    assert.ok(largest <= MAX_STRINGS, `словарь вырос до ${largest} строк`);
    assert.deepEqual(readFactsMap(db, "app"), {});

    assert.deepEqual(
      db.prepare("SELECT id FROM fact_file WHERE repo = 'app'").all(),
      [],
    );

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

it("удаление репозиториев освобождает их строки без изменения соседних фактов", () => {
  const db = openIndex(":memory:");
  const neighbor = fixture();

  try {
    save(
      db,
      "other",
      neighbor,
    );

    const before = identities(db, "other");
    let largest = stringCount(db);

    for (let version = 0; version < REPETITIONS; version += 1) {
      save(
        db,
        "temporary",
        fixture(`name${version}`, `file${version}.ts`),
      );

      assert.deepEqual(removeUnselectedRepos(db, ["other"]), ["temporary"]);
      largest = Math.max(largest, stringCount(db));
    }

    assert.ok(largest <= MAX_STRINGS, `словарь вырос до ${largest} строк`);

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

it("удаление репозитория очищает внешние ссылки и сохраняет строки остальных адресных полей", () => {
  const db = openIndex(":memory:");
  const maps = fixture();
  const [target, use] = maps.factsMap[FILE]!.facts;

  use!.inFunction = "entry.ts///enclosing/function";
  use!.inClass = "entry.ts///C/class";

  use!.origin = {
    file: "removed-origin.ts",
    symbol: target!.symbol,
    repo: "removed",
  };

  use!.binding = {
    file: "removed-binding.ts",
    symbol: use!.symbol,
    repo: "removed",
  };

  use!.originResolution = { source: "import", target: "declaration" };
  use!.likely = "imported";

  const shared = fact(
    FILE,
    "call",
    "shared",
    3,
    {
      origin: {
        file: "removed-origin.ts",
        symbol: use!.inFunction,
        repo: "removed",
      },
      binding: {
        file: "removed-binding.ts",
        symbol: use!.inClass,
        repo: "removed",
      },
    },
  );

  const unique = fact(
    FILE,
    "call",
    "unique",
    4,
    {
      origin: {
        file: "removed-only.ts",
        symbol: "removed-only.ts///target/function",
        repo: "removed",
      },
      binding: {
        file: "removed-only.ts",
        symbol: "removed-only.ts///binding/function",
        repo: "removed",
      },
    },
  );

  maps.factsMap[FILE]!.facts.push(shared, unique);

  try {
    save(
      db,
      "app",
      maps,
    );

    save(
      db,
      "removed",
      fixture("removed", "removed-only.ts"),
    );

    const before = identities(db, "app");

    const retained = db.prepare(`
      SELECT id, value FROM fact_string
      WHERE value IN (?, ?, ?, ?) ORDER BY id
    `);

    const retainedValues = [
      target!.symbol,
      use!.symbol,
      use!.inFunction,
      use!.inClass,
    ];

    const retainedBefore = retained.all(...retainedValues);
    const expected = structuredClone(maps.factsMap);

    for (const item of expected[FILE]!.facts) {
      delete item.origin;
      delete item.binding;
      delete item.originResolution;
      delete item.likely;
    }

    assert.deepEqual(removeUnselectedRepos(db, ["app"]), ["removed"]);
    assert.deepEqual(identities(db, "app"), before);
    assert.deepEqual(readFactsMap(db, "app"), expected);
    assert.equal(retainedBefore.length, 4);
    assert.deepEqual(retained.all(...retainedValues), retainedBefore);

    const released = [
      "removed-origin.ts",
      "removed-binding.ts",
      "removed-only.ts",
      "removed-only.ts///target/function",
      "removed-only.ts///binding/function",
    ];

    const findString = db.prepare("SELECT id FROM fact_string WHERE value = ?");

    for (const value of released)
      assert.equal(findString.get(value), undefined);

    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});

it("полная замена единственного репозитория освобождает прежние строки словаря", () => {
  const db = openIndex(":memory:");
  const before = storageFixture();
  const after = renamedStorageFixture();
  const oldSymbol = before.factsMap["папка/модуль.ts"]!.facts[0]!.symbol;

  try {
    writeRepo(
      db,
      "app",
      before,
      { root: "/app", at: "one", configuration: {} },
    );

    assert.ok(
      db.prepare("SELECT id FROM fact_string WHERE value = ?").get(oldSymbol),
    );

    writeRepo(
      db,
      "app",
      after,
      { root: "/app", at: "two", configuration: {} },
    );

    assert.equal(
      db.prepare("SELECT id FROM fact_string WHERE value = ?").get(oldSymbol),
      undefined,
    );

    assert.deepEqual(readFactsMap(db, "app"), after.factsMap);
    assert.equal(db.prepare("SELECT id FROM fact_data").all().length, 2);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});

it("полная замена сохраняет строки и id, используемые соседним репозиторием", () => {
  const db = openIndex(":memory:");
  const original = storageFixture();
  const oldSymbol = original.factsMap["папка/модуль.ts"]!.facts[0]!.symbol;

  try {
    for (const name of ["app", "other"]) {
      writeRepo(
        db,
        name,
        original,
        { root: `/${name}`, at: "one", configuration: {} },
      );
    }

    const identities = db
      .prepare(
        "SELECT id, symbol_id FROM fact_data WHERE repo = 'other' ORDER BY id",
      )
      .all();

    const symbol = db
      .prepare("SELECT id FROM fact_string WHERE value = ?")
      .get(oldSymbol);

    const changed = renamedStorageFixture();

    writeRepo(
      db,
      "app",
      changed,
      { root: "/app", at: "two", configuration: {} },
    );

    assert.deepEqual(
      db.prepare("SELECT id FROM fact_string WHERE value = ?").get(oldSymbol),
      symbol,
    );

    assert.deepEqual(
      db
        .prepare(
          "SELECT id, symbol_id FROM fact_data WHERE repo = 'other' ORDER BY id",
        )
        .all(),
      identities,
    );

    assert.deepEqual(readFactsMap(db, "other"), original.factsMap);
    assert.deepEqual(readFactsMap(db, "app"), changed.factsMap);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  }

  finally {
    db.close();
  }
});
