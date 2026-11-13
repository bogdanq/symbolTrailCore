/** Выборка контекста не материализует прочие использования и не меняет данные. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { openIndex, readFactsMap, readWriteSites, writeRepo } from "./store.ts";
import { storageFixture } from "./test/storage.ts";

it("читает выбранные объявления и места записей с точными координатами", (test) => {
  const db = openIndex(":memory:");
  test.after(() => db.close());
  const maps = storageFixture();
  const file = Object.keys(maps.fileMap)[0];
  assert.ok(file);
  const group = maps.factsMap[file];
  assert.ok(group);

  group.facts.push({
    role: "ref",
    name: "value",
    symbol: `${file}///value/ref`,
    line: 1,
    access: "write",
    name_start: 0,
  });

  writeRepo(
    db,
    "app",
    maps,
    { root: "/app", at: "test", configuration: {} },
  );

  const declarations = readFactsMap(
    db,
    "app",
    { files: [file], declarationsOnly: true },
  );

  assert.deepEqual(
    declarations[file]?.facts,
    group.facts.filter((fact) => fact.role === "decl"),
  );

  assert.deepEqual(
    [
      ...readWriteSites(
        db,
        "app",
        [file],
      ),
    ],
    [{ file, name: "value", position: 0 }],
  );

  assert.deepEqual(
    readFactsMap(
      db,
      "app",
      { files: [] },
    ),
    {},
  );

  assert.deepEqual(
    readFactsMap(
      db,
      "app",
      { files: [file], skipFiles: [file] },
    ),
    {},
  );

  assert.deepEqual(
    [
      ...readWriteSites(
        db,
        "app",
        [],
      ),
    ],
    [],
  );

  assert.deepEqual(readFactsMap(db, "app"), maps.factsMap);
});
