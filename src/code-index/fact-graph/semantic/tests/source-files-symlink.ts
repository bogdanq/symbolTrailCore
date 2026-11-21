import { linkedSourceFixture } from "./source-fixtures.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { withRepoFixtures } from "../../../../test/pipeline.ts";
import { openTscSession, originFileOfAbs } from "../session.ts";

it("keeps captured symlink identity for TypeScript imports and indexed origins", () => {
  const provider = "export function make() { return new class { run() {} }; }";

  withRepoFixtures(
    {
      original: { "index.ts": provider },
      replacement: { "index.ts": "export const replaced = 1;" },
      app: {
        "index.ts": 'import { make } from "library";\nmake().run();',
      },
    },
    (directories) => {
      const { app, world } = linkedSourceFixture(directories);

      const session = openTscSession(
        app.fileMap,
        undefined,
        world,
        true,
      );

      assert.ok(session);

      try {
        const original = fs.realpathSync.native(
          path.join(directories.original!, "index.ts"),
        );

        assert.equal(
          session.project.program.getSourceFile(original)?.text,
          provider,
        );

        assert.deepEqual(
          originFileOfAbs(
            session,
            {},
            original,
          ),
          {
            repo: "library",
            file: "index.ts",
            facts: [],
          },
        );

        assert.deepEqual(
          session.project.program.raw.getSemanticDiagnostics(),
          [],
        );
      }

      finally {
        session.close();
      }
    },
  );
});
