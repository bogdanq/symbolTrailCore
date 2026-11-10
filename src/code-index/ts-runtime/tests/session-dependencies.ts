import { libraryFixture } from "./session-fixture.ts";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { API } from "../sync.ts";
import { fixture } from "./session-fixture.ts";
import { importedDeclaration } from "./session-inspect.ts";

it("rebuilds a reused Program when a previously missing import appears", (test) => {
  const { root } = fixture(test);
  const entry = path.join(root, "entry.ts");
  const provider = path.join(root, "missing.d.ts");

  fs.writeFileSync(
    path.join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { noLib: true, types: [] },
      files: ["entry.ts"],
    }),
  );

  fs.writeFileSync(
    entry,
    'import { pick } from "./missing"; export const result = pick();',
  );

  const api = new API({ cwd: root });
  test.after(() => api.close());
  const initial = api.updateSnapshot({ openFiles: [entry], reuse: true });
  assert.equal(importedDeclaration(initial, entry), undefined);

  assert.equal(
    api.updateSnapshot({ openFiles: [entry], reuse: true }),
    initial,
  );

  fs.writeFileSync(provider, "export function pick(): 1;");
  const changed = api.updateSnapshot({ openFiles: [entry], reuse: true });
  assert.notEqual(changed, initial);
  assert.equal(importedDeclaration(changed, entry), provider);
  assert.equal(api.programCount, 2);
});

it("refreshes unchanged importers after package exports retargets and declaration removal", (test) => {
  const { root } = fixture(test);
  const { entry, manifest, first, second } = libraryFixture(root);

  const api = new API({ cwd: root });
  test.after(() => api.close());

  assert.equal(
    importedDeclaration(
      api.updateSnapshot({ openFiles: [entry], reuse: true }),
      entry,
    ),
    fs.realpathSync(first),
  );

  fs.writeFileSync(
    manifest,
    JSON.stringify({ name: "library", exports: "./second.d.ts" }),
  );

  const retargeted = api.updateSnapshot({ openFiles: [entry], reuse: true });
  assert.equal(importedDeclaration(retargeted, entry), fs.realpathSync(second));
  fs.rmSync(second);
  const removed = api.updateSnapshot({ openFiles: [entry], reuse: true });
  assert.equal(importedDeclaration(removed, entry), undefined);

  const fresh = new API({ cwd: root });
  test.after(() => fresh.close());
  const rebuilt = fresh.updateSnapshot({ openFiles: [entry] });

  assert.deepEqual(
    removed
      .getProjects()[0]!
      .program.raw.getSemanticDiagnostics()
      .map((diagnostic) => diagnostic.code),
    rebuilt
      .getProjects()[0]!
      .program.raw.getSemanticDiagnostics()
      .map((diagnostic) => diagnostic.code),
  );

  assert.equal(api.programCount, 3);
});
