/** Публичные карточки сохраняют адреса при упаковке листьев без исходника. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "./dispatch.ts";
import { parseMcpCall } from "./cli/parse-call.ts";
import { decl, fact, project, withFiles } from "./facts-query/card/fixture.ts";
import { setCardLimits } from "./facts-query/card/shared/limits.ts";

function usageGraph() {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const parent = decl(
    "b.js",
    "host",
    1,
  );

  const origin = { file: "a.js", symbol: target.symbol };

  return project({
    "a.js": [target],
    "b.js": [
      parent,
      fact(
        "b.js",
        "type",
        "foo",
        1,
        { origin },
      ),
      ...[2, 3, 4].map((line) =>
        fact(
          "b.js",
          "ref",
          "foo",
          line,
          {
            origin,
            parent: parent.symbol,
            access: "read",
            symbol: "b.js/host//foo/ref",
          },
        ),
      ),
    ],
  });
}

it("context packs repeated reads without dropping their addresses", async () => {
  const text = await runCardTool(
    usageGraph(),
    "context",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /^   2 3 4 read foo$/m);
  assert.doesNotMatch(text, /^selection\b/m);
  assert.equal((text.match(/\bread\b/g) ?? []).length, 1);
});

it("dead retains each candidate name and address in the selected file", async () => {
  const graph = project({
    "a.js": [2, 3, 4].map((line) =>
      decl(
        "a.js",
        `unused${line}`,
        line,
      ),
    ),
    "outside.js": [
      decl(
        "outside.js",
        "outside",
        1,
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "dead",
    { queries: [{ src: "a.js" }] },
  );

  assert.doesNotMatch(text, /^selection\b/m);
  assert.doesNotMatch(text, /outside/);

  for (const line of [2, 3, 4]) {
    assert.match(
      text,
      new RegExp(`\\n\\s+${line} unused${line} no-usages(?:\\n|$)`),
    );
  }
});

it("find packs points without changing the raw selection", async () => {
  const text = await runCardTool(
    usageGraph(),
    "find",
    { queries: [{ name: "foo", raw: true }] },
  );

  assert.match(text, /\n\s+2 3 4(?:\s|$)/);
  assert.doesNotMatch(text, /^selection\b/m);
});

it("context keeps arguments separate when packing locations", async () => {
  const host = decl(
    "a.js",
    "host",
    1,
  );

  const graph = project({
    "a.js": [
      host,
      ...[2, 3, 4].map((line) =>
        fact(
          "a.js",
          "call",
          "foo",
          line,
          {
            parent: host.symbol,
            args: line === 4 ? ["other"] : ["value"],
          },
        ),
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", symbol: "host" }] },
  );

  assert.match(text, /^   2 3 call foo · args value · unresolved$/m);
  assert.match(text, /^   4 call foo · args other · unresolved$/m);
  assert.doesNotMatch(text, /^selection\b/m);
});

it("packed context pages retain the exact remaining occurrences", async () => {
  const graph = usageGraph();

  setCardLimits(graph, { CONTEXT_LIST: 3 });

  const first = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  const line = first.split("\n").find((row) => row.startsWith("page "));

  assert.ok(line);
  const next = parseMcpCall(line.slice(5));
  assert.ok(!("error" in next));

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(first, /^   2 3 read foo$/m);
  assert.doesNotMatch(rest, /^selection\b/m);
  assert.match(rest, /^ b\.js:4 read foo · host:1$/m);
  assert.doesNotMatch(rest, /^page /m);
});

it("keeps two indexed ranges on one line when current source is unavailable", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const origin = { file: "a.js", symbol: target.symbol };

  const graph = project({
    "a.js": [target],
    "b.js": [
      fact(
        "b.js",
        "type",
        "foo",
        1,
        { origin },
      ),
      ...[15, 21].map((end) =>
        fact(
          "b.js",
          "call",
          "foo",
          2,
          {
            origin,
            call_start: 10,
            call_end: end,
            name_start: end === 15 ? 10 : 16,
            name_end: end === 15 ? 13 : 19,
          },
        ),
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /2@10 2@16/);
  assert.doesNotMatch(text, /^selection\b/m);
});

it("wraps packed context locations without truncation", async () => {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const graph = project({
    "a.js": [target],
    "b.js": Array.from({ length: 180 }, (_, index) =>
      fact(
        "b.js",
        "ref",
        "foo",
        index + 2,
        {
          origin: { file: "a.js", symbol: target.symbol },
          access: "read",
        },
      ),
    ),
  });

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", symbol: "foo", more: "all" }] },
  );

  const rows = text.split("\n").filter((line) => line.endsWith(" read foo"));

  const locations = rows.flatMap((line) =>
    line.trim().slice(0, -" read foo".length).split(" ").map(Number),
  );

  assert.deepEqual(
    locations,
    Array.from({ length: 180 }, (_, index) => index + 2),
  );

  assert.ok(rows.length < 12);
  assert.ok(rows.every((line) => line.length <= 128));
});

it("context distinguishes JSX attributes", async () => {
  const parent = decl(
    "a.js",
    "host",
    1,
  );

  const graph = project({
    "a.js": [
      parent,
      ...[2, 3].map((line) =>
        fact(
          "a.js",
          "call",
          "foo",
          line,
          {
            parent: parent.symbol,
            jsxAttr: line === 2 ? "first" : "second",
          },
        ),
      ),
    ],
  });

  const selection = { file: "a.js", symbol: "host" };

  const text = await runCardTool(
    graph,
    "context",
    { queries: [selection] },
  );

  assert.match(text, /2 call foo · unresolved · JSX first$/m);
  assert.match(text, /3 call foo · unresolved · JSX second$/m);
  assert.doesNotMatch(text, /2 3 call foo/m);
});

it("context packs position offsets without redundant end offsets", async () => {
  const parent = decl(
    "a.js",
    "host",
    1,
  );

  const graph = project({
    "a.js": [
      parent,
      ...[2, 3].map((line) =>
        fact(
          "a.js",
          "call",
          "foo",
          line,
          {
            parent: parent.symbol,
            call_start: line * 10,
            call_end: line * 10 + 5,
          },
        ),
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", symbol: "host" }] },
  );

  assert.match(text, /2@20 3@30 call foo · unresolved$/m);
  assert.doesNotMatch(text, /@20-25|@30-35/);
  assert.doesNotMatch(text, /^selection\b/m);
});

it("keeps both call addresses and shows their shared source line once", async () => {
  await withFiles({ "b.js": "one(a); two(b);\n" }, async (root, abs) => {
    const target = decl(
      "a.js",
      "foo",
      1,
    );

    const graph = project(
      {
        "a.js": [target],
        "b.js": {
          absPath: abs["b.js"],
          facts: ["one", "two"].map((name, index) =>
            fact(
              "b.js",
              "call",
              name,
              1,
              {
                args: index ? ["b"] : ["a"],
                origin: { file: "a.js", symbol: target.symbol },
              },
            ),
          ),
        },
      },
      root,
    );

    const text = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "a.js", symbol: "foo" }] },
    );

    assert.match(text, /^incoming 2 files=\d+$/m);
    assert.match(text, /^  1:1 call one · args a$/m);
    assert.match(text, /^  1:9 call two · args b$/m);
    assert.match(text, /^\[SOURCE\] b\.js\n1 one\(a\); two\(b\);$/m);
    assert.equal((text.match(/one\(a\); two\(b\);/g) ?? []).length, 1);
  });
});

it("preserves outbound offsets without inventing unverifiable source", async () => {
  await withFiles({ "b.js": "one(a); two(b);\n" }, async (root, abs) => {
    const parent = decl(
      "b.js",
      "host",
      1,
    );

    const graph = project(
      {
        "b.js": {
          absPath: abs["b.js"],
          facts: [
            parent,
            ...["one", "two"].map((name, index) =>
              fact(
                "b.js",
                "call",
                name,
                1,
                {
                  parent: parent.symbol,
                  args: index ? ["b"] : ["a"],
                  call_start: 100 + index * 10,
                  call_end: 106 + index * 10,
                },
              ),
            ),
          ],
        },
      },
      root,
    );

    const text = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "b.js", symbol: "host" }] },
    );

    assert.doesNotMatch(text, /^selection\b/m);
    assert.match(text, /call one/);
    assert.match(text, /call two/);
    assert.match(text, /1@100/);
    assert.match(text, /1@110/);
    assert.doesNotMatch(text, /one\(a\); two\(b\);/);
  });
});
