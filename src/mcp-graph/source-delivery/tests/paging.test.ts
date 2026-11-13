import assert from "node:assert/strict";
import { it } from "node:test";
import { setCardLimits } from "../../facts-query/card/shared/limits.ts";
import { part } from "../../prepared-delivery/fixture.ts";
import { nextRequest, withSourceSession } from "./fixture.ts";

it("does not mark a partly delivered long line and replays frozen projected pages", () => {
  const source = `function selected() {\n  return '${"x".repeat(48_000)}LONG_LINE_END';\n}`;

  return withSourceSession(
    { "a.js": source },
    async ({ request, replay, finish }) => {
      const query = { file: "a.js", symbol: "selected" };
      const first = await request("callees", query);
      const repeated = await request("callees", query);
      const next = nextRequest(repeated);

      assert.deepEqual(Object.keys(next.args), ["queries"]);

      const resumed = await replay(next);

      assert.ok(resumed.includes("x".repeat(100)));
      assert.equal(await replay(next), resumed);
      assert.match(await finish(resumed), /LONG_LINE_END/);

      // Первый независимый план остаётся воспроизводимым после доставки второго.
      assert.match(
        await finish(await replay(nextRequest(first))),
        /LONG_LINE_END/,
      );

      const covered = await request("callees", query);

      assert.doesNotMatch(covered, /LONG_LINE_END|x{100}/);
      assert.match(covered, /context already delivered 1-3/);
    },
  );
});

it("deduplicates source through all-selector continuations and retains undelivered long lines", () => {
  const source = `function selected() {\n  return '${"x".repeat(24_000)}PAYLOAD_END';\n}`;

  return withSourceSession({ "a.js": source }, async ({ request, finish }) => {
    const query = { file: "a.js", symbol: "selected" };
    const first = await request("callees", query);
    assert.deepEqual(Object.keys(nextRequest(first).args), ["queries"]);

    const allQuery = { ...query, more: "all" };
    const all = await request("callees", allQuery);
    assert.deepEqual(Object.keys(nextRequest(all).args), ["queries"]);

    const completed = await finish(all);

    assert.match(completed, /PAYLOAD_END/);
    assert.doesNotMatch(completed, /^\s*1 function selected/m);
    assert.match(completed, /context already delivered 1/);

    const repeated = await request("callees", allQuery);

    assert.doesNotMatch(repeated, /PAYLOAD_END|x{100}/);
    assert.match(repeated, /context already delivered 1-3/);
  });
});

it("does not claim unreceived locations when identical snippets are packed across delivery pages", () => {
  const source = [
    "function a() {}",
    ...Array.from({ length: 1000 }, () => "a();"),
  ].join("\n");

  return withSourceSession({ "a.js": source }, async ({ graph, request }) => {
    setCardLimits(graph, { SHAPE_FORM_LINES: 1000 });
    const query = { name: "a", form: "a()" };

    const first = await request(
      "shape",
      query,
      ...Array.from({ length: 7 }, () => ({ name: "absent" })),
    );

    const firstBlock = first
      .split(/^\[2\]\n/m)[0]
      .replace(/^\[1\]\n/, "")
      .trimEnd();

    assert.ok(part(firstBlock).next);

    const nextQuery = await request("shape", query);

    assert.match(nextQuery, /a\(\);/);
  });
});
