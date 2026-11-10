import assert from "node:assert/strict";
import fs from "node:fs";
import { it } from "node:test";
import { readStoredRepoState } from "../../src/sqlite/store.ts";
import { fixture } from "../helpers/publication-version.ts";

it("keeps the computed stamp for a stamp-only update", async (test) => {
  const input = fixture(test);
  input.put("versionA");
  await input.build();

  fs.utimesSync(
    input.file,
    1000,
    1000,
  );

  const expected = fs.statSync(input.file, { bigint: true });

  await input.build(async () => {
    fs.utimesSync(
      input.file,
      2000,
      2000,
    );
  });

  const db = input.open();

  try {
    assert.equal(
      readStoredRepoState(db, "app")!.files["index.ts"]!.mtimeNs,
      expected.mtimeNs.toString(),
    );
  }

  finally {
    db.close();
  }
});

it("updates a quiet root to its computed Git HEAD", async (test) => {
  const input = fixture(test);
  input.put("versionA");
  await input.build();

  input.git(
    "commit",
    "--allow-empty",
    "-qm",
    "before quiet",
  );

  const expected = input.git("rev-parse", "HEAD");

  await input.build(async () => {
    input.git(
      "commit",
      "--allow-empty",
      "-qm",
      "after quiet",
    );
  });

  const db = input.open();

  try {
    assert.equal(readStoredRepoState(db, "app")!.headSha, expected);
  }

  finally {
    db.close();
  }
});
