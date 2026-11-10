import assert from "node:assert/strict";
import { it } from "node:test";
import { CardCache } from "./card-cache.ts";

/** Прежние проверки бюджета выполняются через публичное пространство общего кэша. */
function testCache(options: {
  maxBytes: number;
  ttlMs: number;
  now?: () => number;
}) {
  const cache = new CardCache(options.maxBytes, options.now);

  const entries = cache.namespace<{ value: string; bytes: number }>("budget", {
    ttlMs: options.ttlMs,
    weight: (_key, entry) => entry.bytes,
  });

  return {
    get(key: string) {
      const found = entries.get(key);

      return found.hit ? found.value.value : undefined;
    },
    set(key: string, value: string, bytes: number) {
      entries.set(key, { value, bytes });
    },
    clear: () => entries.clear(),
    get bytes() {
      return entries.stats().bytes;
    },
    get size() {
      return entries.stats().entries;
    },
  };
}

it("evicts the least recently read entry within one total byte budget", () => {
  const cache = testCache({ maxBytes: 5, ttlMs: 100 });

  cache.set(
    "a",
    "first",
    3,
  );

  cache.set(
    "b",
    "second",
    2,
  );

  assert.equal(cache.bytes, 5);
  assert.equal(cache.get("a"), "first");

  cache.set(
    "c",
    "third",
    2,
  );

  assert.equal(cache.get("b"), undefined);
  assert.equal(cache.get("a"), "first");
  assert.equal(cache.get("c"), "third");
  assert.equal(cache.size, 2);
  assert.equal(cache.bytes, 5);
});

it("does not extend TTL on a hit and removes expired entries before eviction", () => {
  let now = 0;

  const cache = testCache({
    maxBytes: 4,
    ttlMs: 10,
    now: () => now,
  });

  cache.set(
    "a",
    "first",
    2,
  );

  now = 4;

  cache.set(
    "b",
    "second",
    2,
  );

  now = 9;
  assert.equal(cache.get("a"), "first");
  now = 10;

  cache.set(
    "c",
    "third",
    2,
  );

  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.get("b"), "second");
  assert.equal(cache.get("c"), "third");
  assert.equal(cache.bytes, 4);
  now = 14;
  assert.equal(cache.size, 1);
  assert.equal(cache.bytes, 2);
  now = 20;
  assert.equal(cache.get("c"), undefined);
  assert.equal(cache.size, 0);
  assert.equal(cache.bytes, 0);
});

it("replaces byte accounting and restarts TTL only when writing", () => {
  let now = 0;

  const cache = testCache({
    maxBytes: 5,
    ttlMs: 10,
    now: () => now,
  });

  cache.set(
    "a",
    "old",
    4,
  );

  now = 9;

  cache.set(
    "a",
    "new",
    2,
  );

  cache.set(
    "b",
    "other",
    3,
  );

  now = 10;
  assert.equal(cache.get("a"), "new");
  assert.equal(cache.size, 2);
  assert.equal(cache.bytes, 5);
  now = 19;
  assert.equal(cache.size, 0);
  assert.equal(cache.bytes, 0);
});

it("skips oversized values without evicting unrelated entries", () => {
  const cache = testCache({ maxBytes: 5, ttlMs: 100 });

  cache.set(
    "a",
    "old",
    2,
  );

  cache.set(
    "b",
    "other",
    2,
  );

  cache.set(
    "c",
    "oversized",
    6,
  );

  assert.equal(cache.get("c"), undefined);
  assert.equal(cache.bytes, 4);

  cache.set(
    "a",
    "oversized replacement",
    6,
  );

  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.get("b"), "other");
  assert.equal(cache.bytes, 2);
  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(cache.bytes, 0);
});

it("supports disabled budgets and rejects invalid sizes", () => {
  const cache = testCache({ maxBytes: 0, ttlMs: 100 });
  const expired = testCache({ maxBytes: 5, ttlMs: 0 });

  cache.set(
    "a",
    "value",
    1,
  );

  expired.set(
    "a",
    "value",
    1,
  );

  assert.equal(cache.size, 0);
  assert.equal(expired.size, 0);

  assert.throws(
    () =>
      cache.set(
        "a",
        "value",
        -1,
      ),
    RangeError,
  );

  assert.throws(
    () =>
      cache.set(
        "a",
        "value",
        NaN,
      ),
    RangeError,
  );

  assert.throws(() => testCache({ maxBytes: Infinity, ttlMs: 10 }), RangeError);

  assert.throws(() => testCache({ maxBytes: 5, ttlMs: -1 }), RangeError);
});
