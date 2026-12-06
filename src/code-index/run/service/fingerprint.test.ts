import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { fileKey } from "../../ts-runtime/file-key.ts";
import { fixture } from "./fingerprint-fixture.ts";
import { captureIndexRequest, normalizeIndexRequest } from "./fingerprint.ts";
import type { IndexRequest } from "./types.ts";

it("hashes source bytes even when size and mtime match, and includes the file list", async (test) => {
  const request = fixture(test);
  const file = path.join(request.cwd, "a/index.ts");
  const initial = (await captureIndexRequest(request)).fingerprint;
  const stat = fs.statSync(file);
  fs.writeFileSync(file, "export const value = 2;\n");

  fs.utimesSync(
    file,
    stat.atime,
    stat.mtime,
  );

  assert.notEqual((await captureIndexRequest(request)).fingerprint, initial);
  fs.writeFileSync(file, "export const value = 1;\n");
  assert.equal((await captureIndexRequest(request)).fingerprint, initial);

  fs.writeFileSync(
    path.join(request.cwd, "a/added.ts"),
    "export const added = 1;",
  );

  assert.notEqual((await captureIndexRequest(request)).fingerprint, initial);
  fs.unlinkSync(path.join(request.cwd, "a/added.ts"));
  assert.equal((await captureIndexRequest(request)).fingerprint, initial);
});

it("deduplicates physical source reads across overlapping roots and symlink aliases", async (test) => {
  const request = fixture(test);
  const source = path.join(request.cwd, "a/index.ts");
  fs.symlinkSync(source, path.join(request.cwd, "a/linked.ts"));

  request.roots = [
    { name: "a", path: "a" },
    { name: "again", path: "a" },
  ];

  const prepared = await captureIndexRequest(request);
  assert.equal(prepared.inputs.files.statistics.files, 2);
});

it("ignores excluded source bytes and fingerprints exclusions per root", async (test) => {
  const request = fixture(test);
  const root = path.join(request.cwd, "a");
  fs.mkdirSync(path.join(root, "generated"));
  const source = path.join(root, "generated/skip.ts");
  fs.writeFileSync(source, "export const skip = 1;");

  const excluded: IndexRequest = {
    ...request,
    roots: request.roots.map((item) =>
      item.path === "a" ? { ...item, exclude: ["generated/"] } : item,
    ),
  };

  const version = (await captureIndexRequest(excluded)).fingerprint;
  fs.writeFileSync(source, "export const skip = 2;");
  assert.equal((await captureIndexRequest(excluded)).fingerprint, version);

  assert.notEqual((await captureIndexRequest(request)).fingerprint, version);
});

it("reads configuration and inherited configuration bytes once per capture", async (test) => {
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

  await captureIndexRequest(request);

  for (const file of watched) assert.equal(counts.get(file), 1);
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
  const version = (await captureIndexRequest(first)).fingerprint;
  assert.equal((await captureIndexRequest(second)).fingerprint, version);

  assert.notEqual(
    (
      await captureIndexRequest({
        ...first,
        roots: [...first.roots].reverse(),
      })
    ).fingerprint,
    version,
  );

  assert.notEqual(
    (
      await captureIndexRequest({
        ...first,
        environment: { ...first.environment, A_VALUE: "changed" },
      })
    ).fingerprint,
    version,
  );

  assert.notEqual(
    (await captureIndexRequest({ ...first, world: "other" })).fingerprint,
    version,
  );

  assert.equal(first.roots[0]!.path, "./a");
  assert.deepEqual(first.options.changedPaths, ["a/index.ts", "b/index.ts"]);
});
