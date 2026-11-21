import assert from "node:assert/strict";
import { it } from "node:test";
import { CardCache, type CacheRemoval } from "./card-cache.ts";

it("expires mixed TTL entries in their current LRU callback order", () => {
  const removed: string[] = [];
  const cache = new CardCache(32, () => 0);

  const slow = cache.namespace<string>("slow", {
    ttlMs: 30,
    weight: () => 1,
    removed: (value) => removed.push(value),
  });

  const fast = cache.namespace<string>("fast", {
    ttlMs: 10,
    weight: () => 1,
    removed: (value) => removed.push(value),
  });

  slow.set("first", "slow first");
  fast.set("second", "fast second");
  slow.set("last", "slow last");

  assert.deepEqual(fast.get("second", 5), {
    hit: true,
    value: "fast second",
  });

  cache.prune(30);

  assert.deepEqual(removed, ["slow first", "slow last", "fast second"]);
  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.stats().bytes, 0);
});

it("moves aged prefixes in both directions without changing another namespace", () => {
  const removed: string[] = [];
  const cache = new CardCache(32, () => 0);

  const values = cache.namespace<string>("values", {
    ttlMs: 100,
    weight: () => 1,
    removed: (value) => removed.push(value),
  });

  const other = cache.namespace<string>("other", {
    ttlMs: 10,
    weight: () => 1,
    removed: (value) => removed.push(value),
  });

  values.set(
    "extend",
    "extended",
    0,
  );

  values.set(
    "early",
    "early",
    10,
  );

  values.set(
    "keep",
    "kept",
    20,
  );

  other.set(
    "early",
    "other",
    0,
  );

  values.age("extend", 1000);
  values.age("early", -100);
  cache.prune(0);
  assert.deepEqual(removed, ["early"]);
  cache.prune(10);
  assert.deepEqual(removed, ["early", "other"]);

  assert.deepEqual(values.get("extend", 100), {
    hit: true,
    value: "extended",
  });

  assert.deepEqual(values.get("keep", 100), { hit: true, value: "kept" });
  values.age("keep", -50);
  cache.prune(50);
  assert.deepEqual(removed, ["early", "other", "kept"]);
  cache.prune(1100);
  assert.deepEqual(removed, ["early", "other", "kept", "extended"]);
  assert.equal(cache.stats().entries, 0);
});

it("discards replaced, evicted and cleared deadlines before a key is reused", () => {
  const removed: { value: string; reason: CacheRemoval }[] = [];
  const cache = new CardCache(2, () => 0);

  const values = cache.namespace<string>("values", {
    ttlMs: 10,
    weight: () => 1,
    removed: (value, reason) => removed.push({ value, reason }),
  });

  values.set(
    "same",
    "old",
    0,
  );

  values.set(
    "same",
    "new",
    5,
  );

  cache.prune(10);
  assert.deepEqual(values.get("same", 10), { hit: true, value: "new" });

  values.set(
    "b",
    "b",
    5,
  );

  values.get("same", 11);

  values.set(
    "c",
    "c",
    11,
  );

  cache.prune(15);
  assert.deepEqual(values.get("same", 15), { hit: false });
  assert.deepEqual(values.get("c", 15), { hit: true, value: "c" });
  values.clear();

  values.set(
    "same",
    "fresh",
    21,
  );

  cache.prune(30);
  assert.deepEqual(values.get("same", 30), { hit: true, value: "fresh" });
  cache.prune(31);

  assert.deepEqual(removed, [
    { value: "old", reason: "replaced" },
    { value: "b", reason: "evicted" },
    { value: "new", reason: "expired" },
    { value: "c", reason: "invalidated" },
    { value: "fresh", reason: "expired" },
  ]);

  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.stats().bytes, 0);
});

it("retains a due entry whose deadline is extended by another removal callback", () => {
  const removed: string[] = [];
  const cache = new CardCache(32, () => 0);

  const values = cache.namespace<string>("values", {
    ttlMs: 10,
    weight: () => 1,
    removed: extendOther,
  });

  function extendOther(value: string): void {
    removed.push(value);

    if (value === "first") values.age("later", 100);
  }

  values.set("first", "first");
  values.set("later", "later");
  cache.prune(10);
  assert.deepEqual(removed, ["first"]);
  assert.deepEqual(values.get("later", 10), { hit: true, value: "later" });
  cache.prune(110);
  assert.deepEqual(removed, ["first", "later"]);
  assert.equal(cache.stats().entries, 0);
});

it("exposes the remaining expired entries to pruning inside a removal callback", () => {
  const removed: string[] = [];
  let now = 0;
  let remaining: number | undefined;
  const cache = new CardCache(32, () => now);

  const values = cache.namespace<string>("values", {
    ttlMs: 10,
    weight: () => 1,
    removed(value) {
      removed.push(value);

      if (value === "first") remaining = cache.stats().entries;
    },
  });

  values.set("first", "first");
  values.set("second", "second");
  values.set("third", "third");
  now = 10;
  cache.prune();
  assert.equal(remaining, 0);
  assert.deepEqual(removed, ["first", "second", "third"]);
  assert.equal(cache.stats().entries, 0);
});
