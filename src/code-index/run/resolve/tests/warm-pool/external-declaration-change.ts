import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { fixture } from "./fixtures.ts";

export async function externalDeclarationChange(test: TestContext) {
  const f = fixture(test, ["app"]);
  const types = path.join(f.directory, "types");
  fs.mkdirSync(types);
  const declaration = path.join(types, "external.d.ts");

  fs.writeFileSync(
    declaration,
    'export function make(): { precise(): "first" };\n',
  );

  fs.writeFileSync(
    path.join(f.roots[0]!.path, "index.ts"),
    'import { make } from "outside";\nmake().precise();',
  );

  fs.writeFileSync(
    path.join(f.roots[0]!.path, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        noLib: true,
        types: [],
        target: "ESNext",
        module: "ESNext",
        moduleResolution: "Bundler",
        baseUrl: ".",
        paths: { outside: ["../types/external.d.ts"] },
      },
      include: ["*.ts"],
    }),
  );

  const owner = f.pool();
  await f.run(owner);
  assert.equal(owner.stats.apisCreated, 1);
  const created = owner.stats.programsCreated;

  fs.writeFileSync(
    declaration,
    'export function make(): { precise(): "second" };\n',
  );

  const changed = await f.run(owner);
  assert.equal(owner.stats.apisCreated, 1);
  assert.equal(owner.stats.programsCreated, created + 1);
  assert.ok(owner.stats.astReused > 0);

  assert.deepEqual(
    changed,
    await buildFactsMapsInParallel(
      f.snapshots(),
      undefined,
      { jobs: 1 },
    ),
  );
}
