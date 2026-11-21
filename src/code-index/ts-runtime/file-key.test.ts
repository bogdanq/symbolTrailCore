import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { it } from "node:test";
import ts from "typescript";
import { createFileKeyCache, fileKey } from "./file-key.ts";

it("normalizes a repeated absolute path once per cache", (test) => {
  const file = path.resolve("canonical-file.ts");
  const resolve = path.resolve;
  let calls = 0;

  test.mock.method(
    path,
    "resolve",
    (...parts: string[]) => {
      if (parts.length === 1 && parts[0] === file) calls += 1;

      return resolve(...parts);
    },
  );

  syncBuiltinESMExports();

  test.after(() => {
    test.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const cached = createFileKeyCache();
  const expected = ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase();

  assert.equal(cached(file), expected);
  assert.equal(cached(file), expected);
  assert.equal(calls, 1);
  assert.equal(createFileKeyCache()(file), expected);
  assert.equal(calls, 2);
});

it("resolves relative paths against the current cwd without invalidating absolute keys", (test) => {
  const previous = process.cwd();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "file-key-cwd-"));
  const nested = path.join(directory, "nested");
  fs.mkdirSync(nested);

  test.after(() => {
    process.chdir(previous);
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const cached = createFileKeyCache();
  const absolute = path.join(directory, "absolute.ts");
  const absoluteKey = fileKey(absolute);
  process.chdir(directory);
  const first = cached("source.ts");

  assert.equal(first, fileKey("source.ts"));
  assert.equal(cached(absolute), absoluteKey);
  process.chdir(nested);
  assert.notEqual(cached("source.ts"), first);
  assert.equal(cached("source.ts"), fileKey("source.ts"));
  assert.equal(cached(absolute), absoluteKey);
  process.chdir(directory);
  assert.equal(cached("source.ts"), first);
});

it("preserves the runtime case-sensitivity policy for cached paths", (test) => {
  const descriptor = Object.getOwnPropertyDescriptor(
    ts.sys,
    "useCaseSensitiveFileNames",
  );

  assert.ok(descriptor);

  test.after(() =>
    Object.defineProperty(
      ts.sys,
      "useCaseSensitiveFileNames",
      descriptor,
    ),
  );

  const cached = createFileKeyCache();
  const file = path.resolve("MiXeD", "Source.ts");

  Object.defineProperty(
    ts.sys,
    "useCaseSensitiveFileNames",
    { value: true },
  );

  assert.equal(cached(file), file);

  Object.defineProperty(
    ts.sys,
    "useCaseSensitiveFileNames",
    { value: false },
  );

  assert.equal(cached(file), file.toLowerCase());

  Object.defineProperty(
    ts.sys,
    "useCaseSensitiveFileNames",
    { value: true },
  );

  assert.equal(cached(file), file);
});

it(
  "resolves Windows root-relative paths against the current drive",
  {
    skip: process.platform !== "win32",
  },
  (test) => {
    let cwd = "C:\\first";

    test.mock.method(
      process,
      "cwd",
      () => cwd,
    );

    const cached = createFileKeyCache();
    const first = cached("\\source.ts");

    assert.equal(first, fileKey("\\source.ts"));
    cwd = "D:\\second";
    assert.notEqual(cached("\\source.ts"), first);
    assert.equal(cached("\\source.ts"), fileKey("\\source.ts"));
  },
);
