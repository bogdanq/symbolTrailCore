import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import { cardCache } from "../../cache/card-cache.ts";
import { nextRequest, sourceClient, withSourceSession } from "./fixture.ts";

const CACHE_BYTES = 120 * 1024 * 1024;
const SOURCE = `function selected() {\n  return '${"x".repeat(24_000)}VIEW_END';\n}`;
const QUERY = { file: "a.js", symbol: "selected" };

const pressure = cardCache.namespace<number>("source-view-test-pressure", {
  ttlMs: 60_000,
  weight: (_key, bytes) => bytes,
});

beforeEach(() => cardCache.clear());

it("accounts projected cards in the shared 120 MiB budget and restarts an evicted continuation", () => {
  return withSourceSession(
    { "a.js": SOURCE },
    async ({ request, replay, finish }) => {
      await request("context", QUERY);

      const continuation = nextRequest(await request("context", QUERY));
      const views = cardCache.stats("source-views");

      assert.equal(views.entries, 1);
      assert.ok(views.bytes > 0);

      // Вес заполняет бюджет без выделения большого тестового буфера.
      pressure.set("full-budget", CACHE_BYTES);
      assert.equal(cardCache.stats().bytes, CACHE_BYTES);
      assert.equal(cardCache.stats("source-views").entries, 0);

      assert.match(
        await replay(continuation),
        /^view-changed:.*\nrestart context/,
      );

      const restarted = await request("context", QUERY);
      const completed = await finish(restarted);

      assert.match(completed, /context already delivered 1/);
      assert.match(completed, /VIEW_END/);
    },
  );
});

it("keeps projected continuations after timed caches expire", () => {
  return withSourceSession({ "a.js": SOURCE }, async ({ request, replay }) => {
    await request("context", QUERY);

    const continuation = nextRequest(await request("context", QUERY));
    const expected = await replay(continuation);

    cardCache.prune(Number.MAX_SAFE_INTEGER);

    assert.equal(cardCache.stats("prepared-cards").entries, 0);
    assert.equal(cardCache.stats("source-views").entries, 1);
    assert.equal(await replay(continuation), expected);
  });
});

it("isolates saved projected cards between MCP sessions", () => {
  return withSourceSession(
    { "a.js": SOURCE },
    async ({ graph, request, replay }) => {
      await request("context", QUERY);

      const continuation = nextRequest(await request("context", QUERY));
      const expected = await replay(continuation);
      const independent = sourceClient(graph);

      assert.match(await independent.replay(continuation), /^view-changed:/);
      assert.equal(await replay(continuation), expected);
    },
  );
});

it("restarts a projected continuation when its shared cache namespace is cleared", () => {
  return withSourceSession(
    { "a.js": SOURCE },
    async ({ request, replay, finish }) => {
      const first = await request("context", QUERY);
      const continuation = nextRequest(await request("context", QUERY));

      cardCache.clear("source-views");

      assert.match(
        await replay(continuation),
        /^view-changed:.*\nrestart context/,
      );

      assert.match(await finish(await replay(nextRequest(first))), /VIEW_END/);
    },
  );
});
