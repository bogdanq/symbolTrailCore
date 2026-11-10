/** Обратные библиотечные связи выбираются по точной карточке и списку снимков. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { LibCard } from "../code-index/fact-graph";
import type { IndexDb } from "./open";
import { importBindingFixture } from "./import-bindings.support.ts";
import { sqlFactsByLibrary, writeRepo } from "./store.ts";

function assertMissingLibraryTargets(db: IndexDb, number: LibCard): void {
  for (const card of [
    { ...number, pkg: "unrelated" },
    { ...number, signature: "foo(boolean)" },
    { ...number, name: "unrelated" },
  ]) {
    assert.deepEqual(
      sqlFactsByLibrary(
        db,
        card,
        ["app"],
      ),
      [],
    );
  }

  assert.deepEqual(
    sqlFactsByLibrary(
      db,
      number,
      [],
    ),
    [],
  );

  assert.deepEqual(
    sqlFactsByLibrary(
      db,
      number,
      ["missing"],
    ),
    [],
  );
}

it("reads exact library overloads, signature-less imports and selected repositories", (t) => {
  const { db, maps, libs, declarations, uses } = importBindingFixture(t, false);

  writeRepo(
    db,
    "hidden",
    maps,
    { root: "/hidden", at: "test" },
  );

  const number = libs[1];
  const plain = libs[0];
  assert.ok(number && plain);

  assert.deepEqual(
    sqlFactsByLibrary(
      db,
      number,
      ["app"],
    ).map((row) => row.fact),
    [uses[2]],
  );

  assert.deepEqual(
    sqlFactsByLibrary(
      db,
      plain,
      ["app"],
    ).map((row) => row.fact),
    [...declarations.slice(0, 2), ...uses.slice(0, 2)],
  );

  assert.deepEqual(
    sqlFactsByLibrary(
      db,
      number,
      ["app", "hidden"],
    )
      .map((row) => row.repo)
      .sort(),
    ["app", "hidden"],
  );

  assertMissingLibraryTargets(db, number);
});
