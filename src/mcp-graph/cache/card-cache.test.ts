import assert from "node:assert/strict";
import { it } from "node:test";
import { CardCache, type CacheRemoval } from "./card-cache.ts";

it("shares its memory budget across namespaces and evicts the least recently read entry", () => {
  const removed: { value: string; reason: CacheRemoval }[] = [];
  const cache = new CardCache(10, () => 0);

  const first = cache.namespace<string>("first", {
    ttlMs: 100,
    weight: () => 4,
    removed: (value, reason) => removed.push({ value, reason }),
  });

  const second = cache.namespace<string>("second", {
    ttlMs: 100,
    weight: () => 4,
    removed: (value, reason) => removed.push({ value, reason }),
  });

  first.set("same-key", "first");
  second.set("same-key", "second");
  assert.deepEqual(first.get("same-key"), { hit: true, value: "first" });
  second.set("new-key", "new");

  assert.deepEqual(second.get("same-key"), { hit: false });
  assert.deepEqual(first.get("same-key"), { hit: true, value: "first" });
  assert.deepEqual(second.get("new-key"), { hit: true, value: "new" });
  assert.deepEqual(removed, [{ value: "second", reason: "evicted" }]);
  assert.equal(cache.stats().entries, 2);
  assert.equal(cache.stats().bytes, 8);
  assert.equal(first.stats().bytes, 4);
  assert.equal(second.stats().bytes, 4);
});

it("rejects entries above a namespace limit without evicting another namespace", () => {
  const cache = new CardCache(8, () => 0);

  const other = cache.namespace<string>("other", {
    ttlMs: 100,
    weight: (_key, value) => value.length,
  });

  const limited = cache.namespace<string>("limited", {
    ttlMs: 100,
    maxEntryBytes: 4,
    weight: (_key, value) => value.length,
  });

  other.set("key", "keep");
  limited.set("oversized", "123456");

  assert.deepEqual(limited.get("oversized"), { hit: false });
  assert.deepEqual(other.get("key"), { hit: true, value: "keep" });
  assert.equal(cache.stats().entries, 1);
  assert.equal(cache.stats().bytes, 4);

  limited.set("boundary", "fits");
  assert.deepEqual(limited.get("boundary"), { hit: true, value: "fits" });
  assert.deepEqual(other.get("key"), { hit: true, value: "keep" });
  assert.equal(cache.stats().entries, 2);
  assert.equal(cache.stats().bytes, 8);
});

it("applies each namespace TTL and invalidates changed dependencies independently", () => {
  let now = 0;
  let revision = 1;
  const removed: CacheRemoval[] = [];
  const cache = new CardCache(32, () => now);

  const short = cache.namespace<string>("short", {
    ttlMs: 10,
    weight: () => 4,
    removed: (_value, reason) => removed.push(reason),
  });

  const dependent = cache.namespace<{ revision: number; text: string }>(
    "dependent",
    {
      ttlMs: 100,
      weight: () => 4,
      valid: (value) => value.revision === revision,
      removed: (_value, reason) => removed.push(reason),
    },
  );

  short.set("key", "short");
  dependent.set("key", { revision, text: "current" });
  now = 10;

  assert.deepEqual(short.get("key"), { hit: false });

  assert.deepEqual(dependent.get("key"), {
    hit: true,
    value: { revision: 1, text: "current" },
  });

  revision = 2;
  assert.deepEqual(dependent.get("key"), { hit: false });
  assert.deepEqual(removed, ["expired", "invalidated"]);
  assert.equal(cache.stats().bytes, 0);
  assert.equal(cache.stats().entries, 0);
});

it("reports namespace lookup counters and their manager total without resetting them on clear", () => {
  const cache = new CardCache(32, () => 0);

  const first = cache.namespace<string>("first", {
    ttlMs: 100,
    weight: () => 1,
  });

  const second = cache.namespace<string>("second", {
    ttlMs: 100,
    weight: () => 1,
  });

  assert.deepEqual(first.get("key"), { hit: false });
  first.set("key", "value");
  assert.deepEqual(first.get("key"), { hit: true, value: "value" });
  assert.deepEqual(first.get("key"), { hit: true, value: "value" });
  assert.deepEqual(second.get("key"), { hit: false });
  assert.deepEqual(first.stats(), { entries: 1, bytes: 1, hits: 2, misses: 1 });

  assert.deepEqual(second.stats(), {
    entries: 0,
    bytes: 0,
    hits: 0,
    misses: 1,
  });

  assert.deepEqual(cache.stats(), { entries: 1, bytes: 1, hits: 2, misses: 2 });
  cache.clear();
  assert.deepEqual(cache.stats(), { entries: 0, bytes: 0, hits: 2, misses: 2 });
});

it("retains cached undefined values through synchronous and asynchronous loads", async () => {
  const cache = new CardCache(32, () => 0);

  const values = cache.namespace<string | undefined>("values", {
    ttlMs: 100,
    weight: () => 1,
  });

  let builds = 0;

  assert.equal(
    values.load("sync", () => {
      builds++;

      return undefined;
    }),
    undefined,
  );

  assert.deepEqual(values.get("sync"), { hit: true, value: undefined });

  assert.equal(
    values.load("sync", () => {
      builds++;

      return "unexpected";
    }),
    undefined,
  );

  assert.equal(
    await values.loadAsync("async", async () => {
      builds++;

      return undefined;
    }),
    undefined,
  );

  assert.equal(
    await values.loadAsync("async", async () => {
      builds++;

      return "unexpected";
    }),
    undefined,
  );

  assert.equal(builds, 2);
  assert.equal(values.stats().entries, 2);
});

it("returns a synchronous build result without caching it after the builder clears the manager", () => {
  const cache = new CardCache(32, () => 0);

  const values = cache.namespace<string>("values", {
    ttlMs: 100,
    weight: () => 1,
  });

  const value = values.load("key", () => {
    cache.clear();

    return "computed";
  });

  assert.equal(value, "computed");
  assert.deepEqual(values.get("key"), { hit: false });
  assert.equal(cache.stats().entries, 0);

  assert.equal(
    values.load("key", () => "fresh"),
    "fresh",
  );

  assert.deepEqual(values.get("key"), { hit: true, value: "fresh" });
});
