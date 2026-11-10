/** Лимит очереди измеряется байтами; одиночный большой файл остаётся атомарной работой. */
import assert from "node:assert/strict";
import { serialize } from "node:v8";
import { it } from "node:test";
import { PayloadWindow, semanticBytes } from "./payload-window.ts";

it("bounds normal reservations by bytes and admits an oversized file only on its own", () => {
  const flow = new PayloadWindow(100);
  const first = flow.reserve(60);
  assert.equal(flow.canReserve(41), false);
  const second = flow.reserve(40);
  assert.equal(flow.stats().activePayloadBytes, 100);
  assert.throws(() => flow.reserve(1), /cannot enter the byte window/);
  first();
  first();
  assert.equal(flow.stats().activePayloadBytes, 40);
  assert.equal(flow.canReserve(101), false);
  second();
  const oversized = flow.reserve(200);
  assert.equal(flow.canReserve(1), false);
  flow.observeResult({ facts: ["x".repeat(1000)] });
  oversized();
  assert.equal(flow.stats().activePayloadBytes, 0);
  assert.equal(flow.stats().peakPayloadBytes, 200);
  assert.equal(flow.stats().oversizedJobs, 1);
  assert.equal(flow.stats().oversizedResults, 1);
  assert.equal(flow.stats().bufferedResults, 0);
  assert.ok(flow.stats().maximumResultBytes > 100);
});

it("conservatively accounts for strings, repeated references, maps and portable payload fields", () => {
  const origin = { file: "часть.ts", symbol: "value" };

  const value = {
    seq: 99,
    name: "root",
    facts: [{ origin, binding: origin, args: ["🙂", "text"] }, { origin }],
    imports: new Map([["name", { to: "other.ts", importedName: "default" }]]),
    scopes: { bindings: [{ name: "a", start: 0, end: 100, space: "both" }] },
    set: new Set([1, 2, 3]),
    bigint: BigInt(1) << BigInt(1000),
  };

  assert.ok(semanticBytes(value) >= serialize(value).byteLength);
  assert.ok(semanticBytes({ name: "x".repeat(10000) }) > semanticBytes(value));
});

it("rejects invalid configured byte limits", () => {
  for (const bytes of [0, -1, NaN, Infinity, 1.5]) {
    assert.throws(() => new PayloadWindow(bytes), RangeError);
  }
});
