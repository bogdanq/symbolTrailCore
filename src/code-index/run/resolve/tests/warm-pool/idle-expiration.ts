import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fixture, projectOwner } from "./fixtures.ts";

export async function idleExpiration(test: TestContext) {
  const f = fixture(test);
  const owner = f.pool({ idleMs: 120 });
  const initial = await f.run(owner);
  const snapshots = f.snapshots();
  const firstKey = projectOwner(snapshots, "first");
  const secondKey = projectOwner(snapshots, "second");
  const retained = owner.stats.owners.find((slot) => slot.root === secondKey)!;

  for (let attempt = 0; attempt < 20; attempt += 1) {
    await delay(20);

    await f.run(owner, {
      seedFacts: initial,
      resolveOnly: {
        first: new Set(),
        second: new Set(["index.ts", "helper.ts"]),
      },
    });

    if (!owner.stats.owners.some((slot) => slot.root === firstKey)) break;
  }

  assert.equal(owner.stats.workers, 1);
  assert.equal(owner.stats.created, 2);
  assert.equal(owner.stats.owners[0]!.root, secondKey);
  assert.equal(owner.stats.owners[0]!.threadId, retained.threadId);
  assert.ok(owner.stats.evicted > 0);
}
