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

it("callers packs repeated reads without dropping their addresses", async () => {
  const text = await runCardTool(
    usageGraph(),
    "callers",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /\n\s+2 3 4 read/);
  assert.match(text, /selection · total 4 · start 0 · shown 4 · remaining 0/);
  assert.equal((text.match(/\bread\b/g) ?? []).length, 2);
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

  assert.match(text, /selection · total 3 · start 0 · shown 3 · remaining 0/);
  assert.doesNotMatch(text, /outside/);

  for (const line of [2, 3, 4]) {
    assert.match(text, new RegExp(`\\n\\s+${line} unused${line}(?:\\n|$)`));
  }
});

it("find packs points without changing the raw selection", async () => {
  const text = await runCardTool(
    usageGraph(),
    "find",
    { queries: [{ name: "foo", raw: true }] },
  );

  assert.match(text, /\n\s+2 3 4(?:\s|$)/);
  assert.match(text, /selection · total 5 · start 0 · shown 5 · remaining 0/);
});

it("callees keeps arguments separate when packing locations", async () => {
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
    "callees",
    { queries: [{ file: "a.js", symbol: "host" }] },
  );

  assert.match(text, /\n\s+2 3 \(value\)/);
  assert.match(text, /\n\s+4 \(other\)/);
  assert.match(text, /selection · total 3/);
});

it("shape keeps hidden indexed parents separate", async () => {
  const graph = project({
    "b.js": [
      ...[2, 3, 12, 13].map((line) =>
        fact(
          "b.js",
          "call",
          "foo",
          line,
          {
            parent: line < 10 ? "b.js///one/function" : "b.js///two/function",
            args: [],
          },
        ),
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "shape",
    { queries: [{ name: "foo" }] },
  );

  assert.match(text, /\n\s+2 3\n/);
  assert.match(text, /\n\s+12 13(?:\n|$)/);
  assert.doesNotMatch(text, /2 3 12 13/);
});

it("packed callers pages retain the exact remaining occurrences", async () => {
  const graph = usageGraph();

  setCardLimits(graph, { CALLERS_LIST: 3 });

  const first = await runCardTool(
    graph,
    "callers",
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

  assert.match(first, /\n\s+2 3 read/);
  assert.match(rest, /selection · total 4 · start 3 · shown 1 · remaining 0/);
  assert.match(rest, /b.js:4 read/);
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
    "callers",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  assert.match(text, /2@10-15 2@10-21/);
  assert.match(text, /selection · total 3/);
});

it("wraps packed callers locations without truncation", async () => {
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
    "callers",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  const rows = text
    .split("\n")
    .filter((line) => /^\s+\d+(?: \d+)*$/.test(line));

  const locations = rows.flatMap((line) => line.trim().split(" ").map(Number));

  assert.deepEqual(
    locations,
    Array.from({ length: 180 }, (_, index) => index + 2),
  );

  assert.ok(rows.length < 10);
  assert.ok(rows.every((line) => line.length <= 128));
});

for (const tool of ["callees", "shape"] as const) {
  it(`${tool} separates hidden JSX marks`, async () => {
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

    const selection =
      tool === "shape" ? { name: "foo" } : { file: "a.js", symbol: "host" };

    const text = await runCardTool(
      graph,
      tool,
      { queries: [selection] },
    );

    assert.match(text, /\n\s+2\n/);
    assert.match(text, /\n\s+3(?:\n|$)/);
    assert.doesNotMatch(text, /\n\s+2 3/);
  });
}

it("callees retains short standalone rows when packing spans would grow them", async () => {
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
    "callees",
    { queries: [{ file: "a.js", symbol: "host" }] },
  );

  assert.match(text, /\n\s+2\n\s+3(?:\n|$)/);
  assert.doesNotMatch(text, /@20-25|@30-35/);
  assert.match(text, /selection · total 2 · start 0 · shown 2 · remaining 0/);
});

it("retains shared full snippets for different calls on the same line", async () => {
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
      "callers",
      { queries: [{ file: "a.js", symbol: "foo" }] },
    );

    assert.match(text, /callers 2/);
    assert.match(text, /one two/);
    assert.equal(text.split("one(a); two(b);").length - 1, 1);
  });
});

it("callees supplies identical inline code once across different called names", async () => {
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
      "callees",
      { queries: [{ file: "b.js", symbol: "host" }] },
    );

    assert.match(text, /selection · total 2 · start 0 · shown 2 · remaining 0/);
    assert.match(text, /call one/);
    assert.match(text, /call two/);
    assert.equal(text.split("one(a); two(b);").length - 1, 1);
  });
});
