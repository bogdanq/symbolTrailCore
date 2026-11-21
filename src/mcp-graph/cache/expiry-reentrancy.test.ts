import assert from "node:assert/strict";
import { it } from "node:test";
import { CardCache, type CacheRemoval } from "./card-cache.ts";

it("follows live LRU order when a removal callback reads another due entry", () => {
  const removed: string[] = [];
  const cache = new CardCache(32, () => 0);

  const values = cache.namespace<string>("values", {
    ttlMs: 10,
    weight: () => 1,
    removed: moveSecond,
  });

  function moveSecond(value: string): void {
    removed.push(value);

    if (value === "first") values.get("second", 0);
  }

  values.set("first", "first");
  values.set("second", "second");
  values.set("third", "third");
  cache.prune(10);
  assert.deepEqual(removed, ["first", "third", "second"]);
  assert.equal(cache.stats().entries, 0);
});

it("expires a new entry inserted behind the pruning iterator by a callback", () => {
  const removed: string[] = [];
  const cache = new CardCache(32, () => 0);

  const values = cache.namespace<string>("values", {
    ttlMs: 10,
    weight: () => 1,
    removed: insertLast,
  });

  function insertLast(value: string): void {
    removed.push(value);

    if (value === "first")
      values.set(
        "last",
        "last",
        0,
      );
  }

  values.set("first", "first");
  values.set("second", "second");
  cache.prune(10);
  assert.deepEqual(removed, ["first", "second", "last"]);
  assert.equal(cache.stats().entries, 0);
});

it("does not revisit earlier entries aged by a callback until the next prune", () => {
  const removed: string[] = [];
  const cache = new CardCache(32, () => 0);

  const values = cache.namespace<string>("values", {
    ttlMs: 100,
    weight: () => 1,
    removed: ageNeighbors,
  });

  function ageNeighbors(value: string): void {
    removed.push(value);

    if (value === "selected") {
      values.age("before", -100);
      values.age("after", -100);
    }
  }

  values.set(
    "before",
    "before",
    0,
  );

  values.set(
    "selected",
    "selected",
    -90,
  );

  values.set(
    "after",
    "after",
    0,
  );

  cache.prune(10);
  assert.deepEqual(removed, ["selected", "after"]);
  cache.prune(10);
  assert.deepEqual(removed, ["selected", "after", "before"]);
  assert.equal(cache.stats().entries, 0);
});

it("preserves expiry callbacks reached from stats during a global clear", () => {
  const removed: { value: string; reason: CacheRemoval }[] = [];
  let now = 0;
  const cache = new CardCache(32, () => now);

  const values = cache.namespace<string>("values", {
    ttlMs: 10,
    weight: () => 1,
    removed(value, reason) {
      removed.push({ value, reason });

      if (value === "first") cache.stats();
    },
  });

  values.set("first", "first");
  values.set("second", "second");
  values.set("third", "third");
  now = 10;
  cache.clear();

  assert.deepEqual(removed, [
    { value: "first", reason: "invalidated" },
    { value: "second", reason: "expired" },
    { value: "third", reason: "expired" },
  ]);

  assert.equal(cache.stats().entries, 0);
});
