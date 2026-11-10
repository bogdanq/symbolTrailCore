import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { fixture } from "./fixtures.ts";

export async function independentProject(test: TestContext) {
  const f = fixture(
    test,
    {
      first: {
        "index.ts":
          "export function make() { return { precise() { return 1; } }; } make().precise();",
      },
      second: {
        "index.ts":
          "export function make() { return { precise() { return 2; } }; } make().precise();",
      },
    },
    false,
  );

  const initial = await f.run();
  assert.equal(f.pool.stats.programsCreated, 2);
  const threads = new Set(f.pool.stats.owners.map((owner) => owner.threadId));

  fs.writeFileSync(
    path.join(f.directory, "first/index.ts"),
    "export function make() { return { precise() { return 3; } }; } make().precise();",
  );

  const changed = await f.run();
  assert.equal(f.pool.stats.apisCreated, 2);
  assert.equal(f.pool.stats.programsCreated, 3);
  assert.ok(f.pool.stats.programsReused >= 1);

  assert.deepEqual(
    new Set(f.pool.stats.owners.map((owner) => owner.threadId)),
    threads,
  );

  assert.deepEqual(changed.second, initial.second);

  for (const owner of f.pool.stats.owners) {
    assert.equal(owner.liveProgramCount, 1);
    assert.equal(owner.sourceFileCount, 1);
  }
}
