import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fixture } from "./fixtures.ts";

export async function idleEviction(test: TestContext) {
  const f = fixture(test, ["app"]);
  const owner = f.pool({ idleMs: 20 });
  await f.run(owner);
  assert.equal(owner.stats.workers, 1);

  for (let attempt = 0; attempt < 100 && owner.stats.workers > 0; attempt += 1)
    await delay(20);

  assert.equal(owner.stats.workers, 0);
  assert.ok(owner.stats.evicted >= 1);
  f.sources.clear();
  assert.equal(owner.stats.sharedBytes, 0);
  const limited = f.pool({ memoryBytes: 1 });
  await assert.rejects(f.run(limited), /memory budget/);
  assert.equal(limited.stats.created, 0);
}
