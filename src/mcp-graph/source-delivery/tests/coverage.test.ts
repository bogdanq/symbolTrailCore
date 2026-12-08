import { sourceRanges } from "../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { setCardLimits } from "../../facts-query/card/shared/limits.ts";
import { PARENT, withSourceSession } from "./fixture.ts";

it("returns only the uncovered portions of overlapping declarations", () => {
  const source = [
    "function outer() {",
    "  const start = 1;",
    "  function nested() {",
    "    return 'NESTED';",
    "  }",
    "  return start + nested();",
    "}",
  ].join("\n");

  return withSourceSession({ "main.js": source }, async ({ request }) => {
    const nested = await request("context", {
      file: "main.js",
      symbol: "nested",
      direction: "outgoing",
    });

    assert.match(nested, /NESTED/);
    assert.deepEqual(sourceRanges(nested, "main.js"), ["source main.js:3-5"]);

    const outer = await request("context", {
      file: "main.js",
      symbol: "outer",
    });

    assert.doesNotMatch(outer, /NESTED/);
    assert.match(outer, /context already delivered 3-5/);

    assert.deepEqual(sourceRanges(outer, "main.js"), [
      "source main.js:1-2",
      "source main.js:6-7",
    ]);

    const repeated = await request("context", {
      file: "main.js",
      symbol: "outer",
    });

    assert.match(
      repeated,
      /^\[SOURCE\] main\.js\n context already delivered 1-7$/m,
    );
  });
});

it("expands incoming selection without repeating the first caller body", () => {
  const source = [
    "function a() {}",
    "function first() {",
    "  a();",
    "  return 'FIRST_BODY';",
    "}",
    "function second() {",
    "  a();",
    "  return 'SECOND_BODY';",
    "}",
  ].join("\n");

  return withSourceSession({ "a.js": source }, async ({ graph, request }) => {
    setCardLimits(graph, { CONTEXT_INCOMING_LIST: 1 });
    const query = { file: "a.js", symbol: "a", direction: "incoming" };
    const first = await request("context", query);

    assert.match(first, /FIRST_BODY/);
    assert.doesNotMatch(first, /SECOND_BODY/);
    assert.match(first, /\bfirst:2:/);
    assert.doesNotMatch(first, /\bsecond:6:/);
    assert.match(first, /^selection 0\+1\/2 partial/m);

    const all = await request("context", { ...query, more: "all" });
    assert.match(all, /\bfirst:2:/);
    assert.match(all, /\bsecond:6:/);
    assert.doesNotMatch(all, /^selection\b/m);
    assert.doesNotMatch(all, /^1 function a|FIRST_BODY/m);
    assert.match(all, /SECOND_BODY/);
    assert.match(all, /context already delivered 2-5/);
  });
});

it("keeps the relationship addresses when a direction reuses the body", () =>
  withSourceSession({ "a.js": PARENT }, async ({ request }) => {
    const query = { file: "a.js", symbol: "parent" };
    const first = await request("context", query);

    const second = await request("context", {
      ...query,
      direction: "outgoing",
    });

    assert.match(first, /return 'PARENT_BODY'/);
    assert.doesNotMatch(second, /return 'PARENT_BODY'/);
    assert.match(second, /context already delivered 3-7/);
    assert.match(second, /^outgoing 2$/m);
    assert.match(second, /4:3 call a · → a a\.js:1:\d+/);
    assert.match(second, /5:3 call b · → b a\.js:2:\d+/);
  }));

it("shares coverage for a used binding with a direct selection", () => {
  const source =
    "const config = { value: 'BINDING_BODY' };\nfunction selected() {\n  return config.value;\n}";

  return withSourceSession({ "a.js": source }, async ({ request }) => {
    const first = await request("context", {
      file: "a.js",
      symbol: "selected",
    });

    assert.match(first, /^1 .*BINDING_BODY/m);
    assert.match(first, /^outgoing 0$/m);

    const binding = { file: "a.js", symbol: "config" };

    assert.match(
      await request("context", binding),
      /context already delivered 1/,
    );

    const repeated = await request("context", binding);
    assert.doesNotMatch(repeated, /BINDING_BODY/);
    assert.match(repeated, /context already delivered 1/);
  });
});
