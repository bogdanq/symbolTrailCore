import assert from "node:assert/strict";
import { it } from "node:test";
import { StorageValidationError } from "./errors";
import {
  openIndex,
  readFileSkeleton,
  readOutgoingEdges,
  readRepo,
  readStoredRepoState,
  writeRepo,
} from "./store";
import { FILE, META, mapsFor } from "./property-key-fixture";

const RANGE = { line: 2, column: 1, endLine: 3, endColumn: 8 };

function mapsWithEdges() {
  const maps = mapsFor([]);

  maps.fileMap[FILE].out = [
    {
      to: FILE,
      kind: "import",
      specifiers: ["second", "first"],
      line: 2,
      nameLine: { second: 3 },
      importRange: RANGE,
    },
    { to: FILE, kind: "import", specifiers: [], sideEffect: true },
    { to: FILE, repo: "remote", kind: "reexport", specifiers: ["*"] },
  ];

  maps.fileMap[FILE].exports = { first: { file: FILE, line: 7 } };

  return maps;
}

it("сохраняет паритет читателей для локальных, межрепозиторных и пустых импортов", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());
  const maps = mapsWithEdges();

  writeRepo(
    db,
    "remote",
    mapsFor([]),
    META,
  );

  writeRepo(
    db,
    "app",
    maps,
    META,
  );

  for (const repo of ["app", "remote"]) {
    assert.deepEqual(readRepo(db, repo)?.fileMap, readFileSkeleton(db, repo));
  }

  assert.deepEqual(readOutgoingEdges(db, "app")[FILE], maps.fileMap[FILE].out);

  assert.deepEqual(
    readRepo(db, "app")?.fileMap[FILE].exports,
    maps.fileMap[FILE].exports,
  );

  assert.deepEqual(readRepo(db, "remote")?.fileMap[FILE].in, [
    { from: FILE, repo: "app", kind: "reexport", specifiers: ["*"] },
  ]);

  assert.equal(readRepo(db, "missing"), undefined);
  assert.deepEqual(readFileSkeleton(db, "missing"), {});
  assert.deepEqual(readOutgoingEdges(db, "missing"), {});
});

for (const json of [
  "{",
  "null",
  "[]",
  '{"line":1}',
  JSON.stringify({ ...RANGE, line: -1 }),
]) {
  it(`отклоняет повреждённый import_range ${json} во всех читателях`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());

    writeRepo(
      db,
      "app",
      mapsWithEdges(),
      META,
    );

    // Имитируем повреждение файла БД в обход ограничений записи.
    db.pragma("ignore_check_constraints = ON");
    db.prepare("UPDATE file_edge SET import_range = ?").run(json);
    db.pragma("ignore_check_constraints = OFF");

    for (const read of [
      () => readOutgoingEdges(db, "app"),
      () => readFileSkeleton(db, "app"),
      () => readRepo(db, "app"),
    ]) {
      assert.throws(read, (error: unknown) => {
        assert.ok(error instanceof StorageValidationError);
        assert.ok(error.message.includes(`app/${FILE}`));

        if (json === "{") assert.ok(error.cause instanceof SyntaxError);

        return true;
      });
    }

    db.prepare("UPDATE file_edge SET import_range = ?").run(
      JSON.stringify(RANGE),
    );

    assert.ok(readRepo(db, "app"));
  });
}

for (const json of ["{", "null", "[]", '{"hash":42}']) {
  it(`отклоняет повреждённую configuration ${json}`, (t) => {
    const db = openIndex(":memory:");
    t.after(() => db.close());

    writeRepo(
      db,
      "app",
      mapsFor([]),
      META,
    );

    db.prepare("UPDATE repo_watch SET configuration = ?").run(json);

    assert.throws(
      () => readStoredRepoState(db, "app"),
      (error: unknown) => {
        assert.ok(error instanceof StorageValidationError);
        assert.match(error.message, /repo_watch.configuration app/);

        return true;
      },
    );
  });
}

it("читает пустые и nullable значения configuration", (t) => {
  const db = openIndex(":memory:");
  t.after(() => db.close());

  const configurations: Record<string, string | null>[] = [
    {},
    { absent: null, hash: "value" },
  ];

  for (const configuration of configurations) {
    writeRepo(
      db,
      "app",
      mapsFor([]),
      { ...META, configuration },
    );

    assert.deepEqual(
      readStoredRepoState(db, "app")?.configuration,
      configuration,
    );
  }
});
