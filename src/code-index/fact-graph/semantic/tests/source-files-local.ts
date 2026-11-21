import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { withFixture, withRepoFixtures } from "../../../../test/pipeline.ts";
import { openTscSession } from "../session.ts";
import { createTscWorld } from "../world.ts";
import { snapshotOf } from "./source-fixtures.ts";

it("keeps ordinary sessions readable through their loaded Program after a disk edit", () => {
  const source = "export const version = 1;\n";

  withFixture({ "index.ts": source }, (root) => {
    const snapshot = snapshotOf(root, "app");
    const session = openTscSession(snapshot.fileMap);
    assert.ok(session);

    try {
      fs.writeFileSync(
        path.join(root, "index.ts"),
        "export const changed = 2;",
      );

      assert.equal(session.sources.get("index.ts"), source);
    }

    finally {
      session.close();
    }
  });
});

it("preserves pinned absence instead of falling through to a virtual package on disk", () => {
  withRepoFixtures(
    { library: { "index.ts": "export const diskOnly = 1;" } },
    (directories) => {
      const snapshot = snapshotOf(directories.library!, "library");
      const source = path.join(snapshot.path, "index.ts");

      const world = createTscWorld(
        [snapshot],
        {},
        {
          fileExists: (file) => (file === source ? false : undefined),
          readFile: (file) => (file === source ? null : undefined),
        },
      );

      const virtual = path.join(snapshot.path, "node_modules/library/index.ts");

      assert.equal(world.fs.fileExists?.(virtual), false);
      assert.equal(world.fs.readFile?.(virtual), null);
    },
  );
});
