import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { it } from "node:test";
import {
  indexDbRelative,
  openIndex,
  publishIndex,
} from "../../../sqlite/store.ts";
import { fixture } from "./fingerprint-fixture.ts";
import {
  indexRequestFingerprint,
  requestInputFingerprint,
} from "./fingerprint.ts";
import type { IndexRequest } from "./types.ts";

it("includes inherited external configuration and dependency lock bytes", async (test) => {
  const request = fixture(test);

  fs.writeFileSync(
    path.join(request.cwd, "base.json"),
    JSON.stringify({ compilerOptions: { target: "ES5" } }),
  );

  fs.writeFileSync(
    path.join(request.cwd, "a/tsconfig.json"),
    JSON.stringify({ extends: "../base.json", include: ["*.ts"] }),
  );

  const initial = await indexRequestFingerprint(request);

  fs.writeFileSync(
    path.join(request.cwd, "base.json"),
    JSON.stringify({ compilerOptions: { target: "ESNext" } }),
  );

  const configured = await indexRequestFingerprint(request);
  assert.notEqual(configured, initial);

  fs.writeFileSync(
    path.join(request.cwd, "package-lock.json"),
    '{"version":1}',
  );

  assert.notEqual(await indexRequestFingerprint(request), configured);
});

it("includes runtime and catalog bytes in the input fingerprint", async (test) => {
  const request = fixture(test);
  const initial = await requestInputFingerprint(request);

  fs.writeFileSync(
    path.join(request.cwd, "runtime.mjs"),
    "export const runtime = 2;\n",
  );

  const runtime = await requestInputFingerprint(request);
  assert.notEqual(runtime, initial);
  fs.mkdirSync(path.join(request.cwd, ".SymbolTrail"));

  fs.writeFileSync(
    path.join(request.cwd, ".SymbolTrail/index-roots.json"),
    '{"active":"app","db":[]}',
  );

  assert.notEqual(await requestInputFingerprint(request), runtime);
});

it("uses publication revision instead of SQLite initialization and WAL bytes", async (test) => {
  const request = fixture(test);
  const initial = await indexRequestFingerprint(request);
  const inputs = await requestInputFingerprint(request);

  const db = openIndex(
    path.resolve(request.cwd, indexDbRelative(request.world)),
  );

  try {
    assert.equal(await indexRequestFingerprint(request), initial);
    publishIndex(db);
    assert.notEqual(await indexRequestFingerprint(request), initial);
    assert.equal(await requestInputFingerprint(request), inputs);
  }

  finally {
    db.close();
  }
});

it("changes blame compatibility when HEAD changes without changing source text", async (test) => {
  const request = fixture(test);
  const root = path.join(request.cwd, "a");

  const git = (args: string[]) =>
    execFileSync(
      "git",
      args,
      {
        cwd: root,
        stdio: "ignore",
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
      },
    );

  git(["init", "-q"]);
  git(["add", "index.ts"]);

  const identity = [
    "-c",
    "user.name=Index Fixture",
    "-c",
    "user.email=index@example.invalid",
  ];

  git([...identity, "commit", "-qm", "initial"]);
  const withoutBlame = await indexRequestFingerprint(request);
  const blame = { ...request, options: { blame: true } };
  const initial = await indexRequestFingerprint(blame);
  git([...identity, "commit", "--allow-empty", "-qm", "next"]);
  assert.notEqual(await indexRequestFingerprint(blame), initial);
  assert.equal(await indexRequestFingerprint(request), withoutBlame);
});

it("tracks the canonical target of indexed symlinks", async (test) => {
  const request = fixture(test);
  const first = path.join(request.cwd, "first.ts");
  const second = path.join(request.cwd, "second.ts");
  fs.writeFileSync(first, "export const shared = 1;");
  fs.writeFileSync(second, "export const shared = 1;");
  const link = path.join(request.cwd, "a/linked.ts");
  fs.symlinkSync(first, link);
  const initial = await indexRequestFingerprint(request);
  fs.unlinkSync(link);
  fs.symlinkSync(second, link);
  assert.notEqual(await indexRequestFingerprint(request), initial);
});

it("uses request TS configuration instead of an invalid process configuration", async (test) => {
  const request = fixture(test);
  const previous = process.env.FILEGRAPH_TSC_CONFIG;

  process.env.FILEGRAPH_TSC_CONFIG = path.join(
    request.cwd,
    "missing-process-config.json",
  );

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_TSC_CONFIG;

    else process.env.FILEGRAPH_TSC_CONFIG = previous;
  });

  fs.writeFileSync(
    path.join(request.cwd, "request-config.json"),
    JSON.stringify({ compilerOptions: { target: "ES5" } }),
  );

  const automatic = await indexRequestFingerprint(request);

  const explicit: IndexRequest = {
    ...request,
    environment: { FILEGRAPH_TSC_CONFIG: "../request-config.json" },
  };

  const initial = await indexRequestFingerprint(explicit);
  assert.notEqual(initial, automatic);

  fs.writeFileSync(
    path.join(request.cwd, "request-config.json"),
    JSON.stringify({ compilerOptions: { target: "ESNext" } }),
  );

  assert.notEqual(await indexRequestFingerprint(explicit), initial);
});
