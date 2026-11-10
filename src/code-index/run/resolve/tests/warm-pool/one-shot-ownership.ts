import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { fixture } from "./fixtures.ts";

export async function oneShotOwnership(test: TestContext) {
  const f = fixture(test, ["app"]);
  const owner = f.pool({ retain: false });
  const result = await f.run(owner);
  assert.ok(result.app?.["index.ts"]?.facts.length);
  assert.equal(owner.stats.workers, 0);
  assert.equal(owner.stats.apisCreated, 1);
}
