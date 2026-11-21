import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { createTscWorld } from "../../fact-graph/semantic/world.ts";
import { buildRepoIndex } from "../../file-graph/repo/repo-index.ts";
import { createJavascriptPack } from "../../lang/index.ts";
import {
  createSharedFiles,
  openSharedFileSystem,
} from "../../ts-runtime/shared-files.ts";
import { fixture } from "./input-consistency-fixture.ts";

it("preserves known absent configs at the semantic world boundary", (test) => {
  const root = fixture(test);
  const source = path.join(root, "source.ts");
  const packageFile = path.join(root, "package.json");
  const federation = path.join(root, "rspack.config.js");
  fs.writeFileSync(source, "export const value = 1;");

  const { snapshots } = buildRepoIndex(
    [{ name: "app", path: root }],
    createJavascriptPack,
  );

  const shared = createSharedFiles([source]);
  fs.writeFileSync(packageFile, '{"exports":{".":"./source.ts"}}');

  fs.writeFileSync(
    federation,
    'new ModuleFederationPlugin({ name: "transient", exposes: { component: "./source.ts" } });',
  );

  const world = createTscWorld(
    snapshots,
    { app: {} },
    openSharedFileSystem(shared),
  );

  assert.equal(world.fs.fileExists?.(packageFile), false);
  assert.equal(world.fs.readFile?.(packageFile), null);
  assert.equal(world.fs.fileExists?.(federation), false);
  assert.equal(world.fs.readFile?.(federation), null);

  assert.equal(
    world.fs.fileExists?.(path.join(root, "unknown.json")),
    undefined,
  );
});
