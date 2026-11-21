import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));

function fixture(t: TestContext, core: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "project-checks-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  for (const directory of ["tests", "src", "web/ui/src", "web/ui/server"]) {
    fs.mkdirSync(path.join(root, directory), { recursive: true });
  }

  fs.symlinkSync(
    path.join(projectRoot, "node_modules"),
    path.join(root, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );

  fs.copyFileSync(
    path.join(projectRoot, "tests/run.mjs"),
    path.join(root, "tests/run.mjs"),
  );

  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
  fs.writeFileSync(path.join(root, "tsconfig.json"), "{}");

  fs.writeFileSync(
    path.join(root, "web/ui/tsconfig.json"),
    JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }),
  );

  fs.writeFileSync(path.join(root, "src/check.test.ts"), core);

  fs.writeFileSync(
    path.join(root, "web/ui/src/marker.ts"),
    'export const marker = "ui alias";',
  );

  for (const suite of ["src", "server"]) {
    fs.writeFileSync(
      path.join(
        root,
        "web/ui",
        suite,
        "check.test.ts",
      ),
      `import assert from "node:assert/strict";
import { it } from "node:test";
import { marker } from "@/marker";
it("${suite} uses UI config", () => assert.equal(marker, "ui alias"));`,
    );
  }

  return (suite = "all", ...options: string[]) =>
    spawnSync(
      process.execPath,
      [path.join(root, "tests/run.mjs"), suite, ...options],
      {
        cwd: os.tmpdir(),
        encoding: "utf8",
        timeout: 10_000,
        env: { ...process.env, TSX_TSCONFIG_PATH: "/unused/tsconfig.json" },
      },
    );
}

it("keeps failures, cancellations and skips visible and runs the remaining layers", (t) => {
  const run = fixture(
    t,
    `import assert from "node:assert/strict";
import { it } from "node:test";
it("expected failure", () => assert.fail("fixture failure"));
it.skip("explicit skip", () => {});
it("pending cancellation", () => new Promise(() => {}));`,
  );

  const result = run();
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /fixture failure/);
  assert.match(result.stdout, /# fail 1/);
  assert.match(result.stdout, /# cancelled 1/);
  assert.match(result.stdout, /# skipped 1/);
  assert.match(result.stdout, /ok 1 - src uses UI config/);
  assert.match(result.stdout, /ok 1 - server uses UI config/);
});

it("reports a skip as a skip and returns success for passing layers", (t) => {
  const run = fixture(
    t,
    `import { it } from "node:test";
it.skip("explicit skip", () => {});`,
  );

  const result = run();
  assert.ifError(result.error);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /# pass 0/);
  assert.match(result.stdout, /# skipped 1/);
  assert.match(result.stdout, /ok 1 - server uses UI config/);
});

it("returns failure for cancellation even when the other layers pass", (t) => {
  const run = fixture(
    t,
    `import { it } from "node:test";
it("pending cancellation", () => new Promise(() => {}));`,
  );

  const result = run();
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /# fail 0/);
  assert.match(result.stdout, /# cancelled 1/);
  assert.match(result.stdout, /ok 1 - server uses UI config/);
});

it("forwards test filters without counting filtered cases as passed", (t) => {
  const run = fixture(
    t,
    `import assert from "node:assert/strict";
import { it } from "node:test";
it("excluded failure", () => assert.fail("must be filtered"));
it("selected behavior", () => {});`,
  );

  const result = run("core", "--test-name-pattern=selected behavior");
  assert.ifError(result.error);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /# pass 1/);
  assert.match(result.stdout, /# skipped 1/);
});
