import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import { fixture } from "./fingerprint-fixture.ts";
import {
  indexRequestFingerprint,
  requestInputFingerprint,
} from "./fingerprint.ts";

it("uses request Git environment without scanning gitignored captures from process fallback", async (test) => {
  const request = fixture(test);
  const root = path.join(request.cwd, "a");

  execFileSync(
    "git",
    ["init", "-q"],
    { cwd: root, stdio: "ignore" },
  );

  fs.writeFileSync(path.join(root, ".gitignore"), "ignored.ts\n");
  const ignored = path.join(root, "ignored.ts");
  fs.writeFileSync(ignored, "export const ignored = 1;");
  const brokenIndex = path.join(request.cwd, "broken-index");
  fs.writeFileSync(brokenIndex, "not a git index");
  const previous = process.env.GIT_INDEX_FILE;
  process.env.GIT_INDEX_FILE = brokenIndex;

  test.after(() => {
    if (previous === undefined) delete process.env.GIT_INDEX_FILE;

    else process.env.GIT_INDEX_FILE = previous;
  });

  const initial = await indexRequestFingerprint(request);
  fs.writeFileSync(ignored, "export const ignored = 2;");
  assert.equal(await indexRequestFingerprint(request), initial);

  const fallback = {
    ...request,
    environment: { GIT_INDEX_FILE: brokenIndex },
  };

  const walked = await indexRequestFingerprint(fallback);
  fs.writeFileSync(ignored, "export const ignored = 3;");
  assert.notEqual(await indexRequestFingerprint(fallback), walked);
});

it("ignores generated index outputs while keeping catalog input changes visible", async (test) => {
  const request = fixture(test);
  request.roots = [{ name: "app", path: "." }];
  const initial = await requestInputFingerprint(request);
  const generated = path.join(request.cwd, ".SymbolTrail/db/app");
  fs.mkdirSync(generated, { recursive: true });
  fs.writeFileSync(path.join(generated, "index.sqlite"), "index output");
  fs.writeFileSync(path.join(generated, "index.sqlite-wal"), "pending writes");

  fs.writeFileSync(
    path.join(generated, "generated.ts"),
    "export const internal = 1;",
  );

  assert.equal(await requestInputFingerprint(request), initial);

  fs.writeFileSync(
    path.join(request.cwd, ".SymbolTrail/index-roots.json"),
    '{"active":"app","db":[]}',
  );

  assert.notEqual(await requestInputFingerprint(request), initial);
});
