import assert from "node:assert/strict";
import { it } from "node:test";
import { CardCache, type CacheRemoval } from "./card-cache.ts";

it("retains entries without TTL until eviction or explicit clearing", () => {
  const removed: { value: string; reason: CacheRemoval }[] = [];
  const cache = new CardCache(2, () => 0);

  const untimed = cache.namespace<string>("untimed", {
    weight: () => 1,
    removed: (value, reason) => removed.push({ value, reason }),
  });

  const timed = cache.namespace<string>("timed", {
    ttlMs: 10,
    weight: () => 1,
  });

  untimed.set("first", "first");
  timed.set("temporary", "temporary");
  cache.prune(Number.MAX_SAFE_INTEGER);
  untimed.age("first", -100);

  assert.deepEqual(untimed.get("first"), { hit: true, value: "first" });
  assert.deepEqual(timed.get("temporary"), { hit: false });

  untimed.set("second", "second");
  timed.set("new", "new");

  assert.deepEqual(untimed.get("first"), { hit: false });
  assert.deepEqual(removed, [{ value: "first", reason: "evicted" }]);
  untimed.clear();

  assert.deepEqual(removed, [
    { value: "first", reason: "evicted" },
    { value: "second", reason: "invalidated" },
  ]);

  assert.equal(cache.stats().bytes, 1);
});
