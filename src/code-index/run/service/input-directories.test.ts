import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import {
  indexDbRelative,
  openIndexRead,
  readFactsMap,
} from "../../../sqlite/store.ts";
import { createIndexRequest, createIndexService } from "./client.ts";
import { fixture } from "./fingerprint-fixture.ts";
import { captureIndexRequest, validateIndexInputs } from "./fingerprint.ts";

for (const extension of ["js", "ts"]) {
  it(`publishes an index with a path alias pointing to a directory (${extension})`, async (test) => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "index-directory-alias-"),
    );

    test.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, "target"));

    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          paths: { "@target": ["target"] },
          allowJs: true,
          noLib: true,
        },
      }),
    );

    fs.writeFileSync(
      path.join(root, `app.${extension}`),
      'import { target } from "@target"; export const result = target();',
    );

    fs.writeFileSync(
      path.join(root, `target/index.${extension}`),
      "export function target() { return 1; }",
    );

    const service = createIndexService({
      budget: { jobs: 1, memoryBytes: 1024 ** 3 },
      retainWarm: false,
    });

    test.after(() => service.close());

    await service.index(
      createIndexRequest(
        [{ name: "app", path: root }],
        "app",
        { cwd: root, blame: false, vectors: false, writeCatalog: false },
      ),
      { onEvent: () => {} },
    );

    const db = openIndexRead(path.join(root, indexDbRelative("app")));
    test.after(() => db.close());
    const facts = readFactsMap(db, "app");

    const call = facts[`app.${extension}`]?.facts.find(
      (fact) => fact.role === "call" && fact.name === "target",
    );

    assert.equal(call?.origin?.file, `target/index.${extension}`);
  });
}

for (const symlink of [false, true]) {
  it(`validates an unchanged optional directory${symlink ? " symlink" : ""}`, async (test) => {
    const request = fixture(test);
    const directory = path.join(request.cwd, "candidate");
    fs.mkdirSync(directory);
    const candidate = symlink ? path.join(request.cwd, "linked") : directory;

    if (symlink) fs.symlinkSync(directory, candidate);

    const baseline = await captureIndexRequest(request);
    assert.equal(baseline.inputs.files.captureUsed(candidate), undefined);

    await validateIndexInputs(
      request,
      baseline.inputs,
      [],
    );
  });
}

it("rejects an optional directory that becomes a file before publication", async (test) => {
  const request = fixture(test);
  const candidate = path.join(request.cwd, "candidate");
  fs.mkdirSync(candidate);
  const baseline = await captureIndexRequest(request);
  assert.equal(baseline.inputs.files.captureUsed(candidate), undefined);
  fs.rmdirSync(candidate);
  fs.writeFileSync(candidate, "now a file");

  await assert.rejects(
    validateIndexInputs(
      request,
      baseline.inputs,
      [],
    ),
    /Index inputs changed before publication/,
  );
});

it("rejects a captured file that becomes a directory before publication", async (test) => {
  const request = fixture(test);
  const candidate = path.join(request.cwd, "candidate");
  fs.writeFileSync(candidate, "original file");
  const baseline = await captureIndexRequest(request);
  assert.ok(baseline.inputs.files.captureUsed(candidate));
  fs.unlinkSync(candidate);
  fs.mkdirSync(candidate);

  await assert.rejects(
    validateIndexInputs(
      request,
      baseline.inputs,
      [],
    ),
    /Index inputs changed before publication/,
  );
});
