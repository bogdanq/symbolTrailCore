import { persistentMode } from "./source-fixtures.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import ts from "typescript";
import { withFixture } from "../../../../test/pipeline.ts";
import {
  createSharedFiles,
  openSharedFileSystem,
} from "../../../ts-runtime/shared-files.ts";
import { openTscSession, originFileOfAbs } from "../session.ts";
import { createTscWorld } from "../world.ts";
import { snapshotOf } from "./source-fixtures.ts";

for (const persistent of [false, true]) {
  it(`preserves captured configured project membership after root deletion (persistent=${persistent})`, (test) => {
    persistentMode(test, persistent);

    withFixture(
      {
        "tsconfig.json": JSON.stringify({
          compilerOptions: { target: "ES5", module: "ESNext" },
          include: ["*.ts"],
        }),
        "provider.ts":
          "export function make() { return new class { run() {} }; }",
        "entry.ts": 'import { make } from "./provider";\nmake().run();',
      },
      (root) => {
        const snapshot = snapshotOf(root, "app");
        const config = path.join(root, "tsconfig.json");

        const shared = createSharedFiles([
          ...Object.values(snapshot.fileMap).map((file) => file.absPath),
          config,
        ]);

        const world = createTscWorld(
          [snapshot],
          {},
          openSharedFileSystem(shared),
        );

        const inspect = () => {
          const session = openTscSession(
            snapshot.fileMap,
            undefined,
            world,
            true,
          );

          assert.ok(session);

          try {
            return {
              config: session.project.configFileName,
              target: session.project.program.getCompilerOptions().target,
              origin: originFileOfAbs(
                session,
                {},
                world.physicalPath(path.join(root, "provider.ts")),
              ),
              diagnostics: session.project.program.raw.getSemanticDiagnostics(),
            };
          }

          finally {
            session.close();
          }
        };

        const initial = inspect();
        assert.equal(initial.config, config);
        assert.equal(initial.target, ts.ScriptTarget.ES5);
        assert.deepEqual(initial.origin, { file: "provider.ts", facts: [] });
        assert.deepEqual(initial.diagnostics, []);
        fs.rmSync(root, { recursive: true });
        assert.deepEqual(inspect(), initial);
      },
    );
  });
}
