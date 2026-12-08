import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { it } from "node:test";
import { cardCache } from "../../cache/card-cache.ts";
import { nextRequest, withSourceSession } from "./fixture.ts";

it("resends only the changed file after its fingerprint changes", () => {
  const left =
    "function a() {}\nfunction first() {\n  a();\n  return 'BODY_OLD';\n}";

  const right =
    "function b() {}\nfunction second() {\n  b();\n  return 'RIGHT_BODY';\n}";

  return withSourceSession(
    { "left.js": left, "right.js": right },
    async ({ absolute, request }) => {
      const leftQuery = { file: "left.js", symbol: "first" };
      const rightQuery = { file: "right.js", symbol: "second" };
      assert.match(await request("context", leftQuery), /BODY_OLD/);
      assert.match(await request("context", rightQuery), /RIGHT_BODY/);
      writeFileSync(absolute["left.js"], left.replace("BODY_OLD", "BODY_NEW"));
      assert.match(await request("context", leftQuery), /BODY_NEW/);
      assert.doesNotMatch(await request("context", rightQuery), /RIGHT_BODY/);
    },
  );
});

it("retains projected continuations after prepared cache eviction and rejects changed source", () => {
  const source = `function selected() {\n  return '${"x".repeat(24_000)}OLD_END';\n}`;

  return withSourceSession(
    { "a.js": source },
    async ({ absolute, request, replay }) => {
      const query = { file: "a.js", symbol: "selected" };
      await request("context", query);

      const projected = nextRequest(await request("context", query));
      const expected = await replay(projected);
      cardCache.clear("prepared-cards");

      assert.equal(await replay(projected), expected);

      writeFileSync(absolute["a.js"], source.replace("OLD_END", "NEW_END"));

      assert.match(await replay(projected), /^view-changed:/);
    },
  );
});

it("rejects a projected tail after republication even when its visible source stays identical", () => {
  const source = `function selected() {\n  return '${"x".repeat(24_000)}SAME_END';\n}`;

  return withSourceSession(
    { "a.js": source },
    async ({ graph, request, replay }) => {
      const query = { file: "a.js", symbol: "selected" };
      await request("context", query);

      const projected = nextRequest(await request("context", query));
      graph.meta.version = "republished-same-source";

      assert.match(await replay(projected), /^view-changed:/);
    },
  );
});

it("invalidates source receipts and projected tails after an edit outside the selected body", () => {
  const source = `function selected() {\n  return '${"x".repeat(24_000)}SAME_END';\n}\nconst outside = 'OLD';`;

  return withSourceSession(
    { "a.js": source },
    async ({ absolute, request, replay, finish }) => {
      const query = { file: "a.js", symbol: "selected" };
      await request("context", query);

      const projected = nextRequest(await request("context", query));
      writeFileSync(absolute["a.js"], source.replace("'OLD'", "'NEW'"));

      assert.match(await replay(projected), /^view-changed:/);

      const fresh = await request("context", query);

      assert.doesNotMatch(fresh, /context already delivered/);
      assert.match(await finish(fresh), /SAME_END/);
      assert.doesNotMatch(await request("context", query), /SAME_END/);
    },
  );
});
