import { sourceRanges } from "../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { setCardLimits } from "../../facts-query/card/shared/limits.ts";
import { PARENT, withSourceSession } from "./fixture.ts";

it("retains covered file headings while omitting empty ranges and repeated source", () => {
  const source = [
    "import { a } from './dep.js';",
    "function first() {",
    "  a();",
    "  return 'FIRST_BODY';",
    "}",
    "function second() {",
    "  a();",
    "  return 'SECOND_BODY';",
    "}",
  ].join("\n");

  const sources = { "main.js": source, "dep.js": "export function a() {}" };

  return withSourceSession(sources, async ({ request }) => {
    const first = await request("callees", {
      file: "main.js",
      symbol: "first",
    });

    assert.match(first, /\[SOURCE\] main\.js\n/);
    assert.deepEqual(sourceRanges(first, "dep.js"), ["source dep.js:1-1"]);

    const second = await request("callees", {
      file: "main.js",
      symbol: "second",
    });

    assert.match(second, /\[SOURCE\] main\.js\n/);
    assert.doesNotMatch(second, /^1 import/m);
    assert.match(second, /^\[SOURCE\] dep\.js\n context already delivered 1$/m);
    assert.match(second, /SECOND_BODY/);
    assert.match(second, /a function dep\.js:1/);

    assert.match(
      second,
      /\[SOURCE\] main\.js\n[\s\S]*\n context already delivered 1$/,
    );

    const repeated = await request("callees", {
      file: "main.js",
      symbol: "second",
    });

    assert.match(
      repeated,
      /^\[SOURCE\] main\.js\n context already delivered 1,6-9$/m,
    );

    assert.doesNotMatch(repeated, /SECOND_BODY/);
    assert.match(repeated, /a function dep\.js:1/);
    assert.match(repeated, /context already delivered 1,6-9/);
  });
});

it("expands all selections while delivering only previously unseen source", () => {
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
    setCardLimits(graph, { CALLERS_LIST: 1 });
    const query = { file: "a.js", symbol: "a" };
    const first = await request("callers", query);
    assert.match(first, /FIRST_BODY/);
    assert.doesNotMatch(first, /SECOND_BODY/);
    assert.match(first, /selection\b 0\+1\/2 partial/m);

    const all = await request("callers", { ...query, more: "all" });
    assert.doesNotMatch(all, /^selection\b/m);
    assert.doesNotMatch(all, /FIRST_BODY/);
    assert.match(all, /SECOND_BODY/);
    assert.match(all, /context already delivered 2-5/);

    const repeated = await request("callers", { ...query, more: "all" });
    assert.doesNotMatch(repeated, /FIRST_BODY|SECOND_BODY/);

    assert.doesNotMatch(repeated, /^selection\b/m);

    assert.match(repeated, /context already delivered 2-9/);
  });
});

it("omits the shared parent of different callers queries while preserving both relationships", () => {
  return withSourceSession({ "a.js": PARENT }, async ({ request }) => {
    const first = await request("callers", { file: "a.js", symbol: "a" });
    const second = await request("callers", { file: "a.js", symbol: "b" });

    assert.match(first, /return 'PARENT_BODY'/);
    assert.doesNotMatch(second, /return 'PARENT_BODY'/);
    assert.match(second, /context already delivered 3-7/);
    assert.match(second, /callers=1/);
    assert.match(second, /parent/);
  });
});

it("keeps context bindings in the same coverage as function bodies", () => {
  const source =
    "const config = { value: 'BINDING_BODY' };\nfunction selected() {\n  return config.value;\n}";

  return withSourceSession({ "a.js": source }, async ({ request }) => {
    const query = { file: "a.js", symbol: "selected" };
    assert.match(await request("callees", query), /BINDING_BODY/);

    const repeated = await request("callees", query);

    assert.doesNotMatch(repeated, /BINDING_BODY/);
    assert.match(repeated, /context already delivered 1-4/);
  });
});
