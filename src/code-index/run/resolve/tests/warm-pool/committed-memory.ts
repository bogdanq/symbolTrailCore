import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { fixture } from "./fixtures.ts";

export async function committedMemory(test: TestContext) {
  const f = fixture(test);
  const owner = f.pool({ memoryBytes: 512 * 1024 * 1024 });
  let active = 0;

  const result = await f.run(owner, {
    onTypes() {
      active = Math.max(active, owner.stats.active);
    },
  });

  assert.equal(Object.keys(result).length, 2);
  assert.equal(active, 2);
  assert.equal(owner.stats.created, 2);
  assert.equal(owner.stats.retainedMemoryBytes, 128 * 1024 * 1024);
  assert.ok(owner.stats.retainedBytes <= owner.stats.retainedMemoryBytes);
  assert.ok(owner.stats.workers < 2);
  assert.ok(owner.stats.evicted > 0);

  assert.equal(
    owner.stats.retainedBytes,
    owner.stats.owners.reduce((bytes, slot) => bytes + slot.committedBytes, 0),
  );
}
