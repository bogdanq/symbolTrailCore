import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { fileKey } from "../../ts-runtime/file-key.ts";
import { fixture } from "./fingerprint-fixture.ts";
import {
  captureIndexRequest,
  indexRequestFingerprint,
  normalizeIndexRequest,
  validateIndexInputs,
} from "./fingerprint.ts";
import type { IndexRequest } from "./types.ts";

it("hashes source bytes even when size and mtime match, and includes the file list", async (test) => {
  const request = fixture(test);
  const file = path.join(request.cwd, "a/index.ts");
  const initial = await indexRequestFingerprint(request);
  const stat = fs.statSync(file);
  fs.writeFileSync(file, "export const value = 2;\n");

  fs.utimesSync(
    file,
    stat.atime,
    stat.mtime,
  );

  assert.notEqual(await indexRequestFingerprint(request), initial);
  fs.writeFileSync(file, "export const value = 1;\n");
  assert.equal(await indexRequestFingerprint(request), initial);

  fs.writeFileSync(
    path.join(request.cwd, "a/added.ts"),
    "export const added = 1;",
  );

  assert.notEqual(await indexRequestFingerprint(request), initial);
  fs.unlinkSync(path.join(request.cwd, "a/added.ts"));
  assert.equal(await indexRequestFingerprint(request), initial);
});

it("deduplicates physical source reads across overlapping roots and symlink aliases in both phases", async (test) => {
  const request = fixture(test);
  const source = path.join(request.cwd, "a/index.ts");
  fs.symlinkSync(source, path.join(request.cwd, "a/linked.ts"));

  request.roots = [
    { name: "a", path: "a" },
    { name: "again", path: "a" },
  ];

  const prepared = await captureIndexRequest(request);
  assert.equal(prepared.inputs.files.statistics.files, 2);

  const final = await validateIndexInputs(
    request,
    prepared.inputs,
    [],
  );

  assert.equal(final.files, 2);
});

it("reads configuration and inherited configuration bytes once per validation phase", async (test) => {
  const request = fixture(test);

  request.roots = [
    { name: "a", path: "a" },
    { name: "again", path: "a" },
  ];

  const base = path.join(request.cwd, "base.json");
  const config = path.join(request.cwd, "a/tsconfig.json");
  fs.writeFileSync(base, '{"compilerOptions":{"target":"ESNext"}}');
  fs.writeFileSync(config, '{"extends":"../base.json","include":["*.ts"]}');

  const watched = new Set(
    [base, config].map((file) => fileKey(fs.realpathSync.native(file))),
  );

  const counts = new Map<string, number>();
  const readFile = fs.readFileSync;

  test.mock.method(
    fs,
    "readFileSync",
    (...args: Parameters<typeof readFile>) => {
      const file = String(args[0]);

      if (watched.has(file)) counts.set(file, (counts.get(file) ?? 0) + 1);

      return readFile(...args);
    },
  );

  const prepared = await captureIndexRequest(request);

  await validateIndexInputs(
    request,
    prepared.inputs,
    [],
  );

  for (const file of watched) assert.equal(counts.get(file), 2);
});

it("normalizes object order and changed paths while preserving root order and environment", async (test) => {
  const request = fixture(test);

  const first: IndexRequest = {
    ...request,
    roots: [{ path: "./a", name: "a" }, request.roots[1]!],
    options: {
      blame: false,
      rebuild: false,
      changedPaths: ["a/index.ts", "b/index.ts"],
    },
    environment: { Z_VALUE: "z", A_VALUE: "a" },
  };

  const second: IndexRequest = {
    ...request,
    options: {
      changedPaths: ["b/index.ts", "./a/index.ts", "a/index.ts"],
      rebuild: false,
      blame: false,
    },
    environment: { A_VALUE: "a", Z_VALUE: "z" },
  };

  assert.deepEqual(normalizeIndexRequest(first), normalizeIndexRequest(second));
  const version = await indexRequestFingerprint(first);
  assert.equal(await indexRequestFingerprint(second), version);

  assert.notEqual(
    await indexRequestFingerprint({
      ...first,
      roots: [...first.roots].reverse(),
    }),
    version,
  );

  assert.notEqual(
    await indexRequestFingerprint({
      ...first,
      environment: { ...first.environment, A_VALUE: "changed" },
    }),
    version,
  );

  assert.notEqual(
    await indexRequestFingerprint({ ...first, world: "other" }),
    version,
  );

  assert.equal(first.roots[0]!.path, "./a");
  assert.deepEqual(first.options.changedPaths, ["a/index.ts", "b/index.ts"]);
});
