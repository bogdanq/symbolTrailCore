import assert from "node:assert/strict";
import { it } from "node:test";
import {
  readPublication,
  readRepo,
  readStoredRepoState,
  writeRepo,
} from "../../src/sqlite/store.ts";
import { fixture } from "../helpers/publication-version.ts";

it("preserves the published snapshot when cancellation occurs at the publication gate", async (test) => {
  const input = fixture(test);
  input.put("versionA");
  await input.build();
  let db = input.open();
  const expected = readStoredRepoState(db, "app");
  const publication = readPublication(db);
  db.close();
  input.put("versionB");
  const controller = new AbortController();
  const failure = new Error("cancel publication");

  await assert.rejects(
    input.build(async () => {
      controller.abort(failure);
    }, controller.signal),
    (error) => error === failure,
  );

  db = input.open();

  try {
    assert.deepEqual(readStoredRepoState(db, "app"), expected);
    assert.equal(readPublication(db), publication);
  }

  finally {
    db.close();
  }
});

it("rolls back a repo write with incomplete captured source metadata", async (test) => {
  const input = fixture(test);
  input.put("versionA");
  await input.build();
  const db = input.open();

  try {
    const expected = readStoredRepoState(db, "app");
    const publication = readPublication(db);
    const maps = readRepo(db, "app")!;

    assert.throws(
      () =>
        writeRepo(
          db,
          "app",
          {
            ...maps,
            source: { headSha: "replacement", files: {} },
          },
          { root: input.root, at: "replacement", configuration: {} },
        ),
      /Missing captured source version/,
    );

    assert.deepEqual(readStoredRepoState(db, "app"), expected);
    assert.equal(readPublication(db), publication);
  }

  finally {
    db.close();
  }
});
