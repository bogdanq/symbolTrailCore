import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { runCardTool } from "../../../dispatch.ts";
import { graphFromSources } from "../../../prepared-delivery/fixture.ts";
import { ageCardCache, cardBuildCount } from "../../model-cache.ts";
import { decl, fact, project, withFiles } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";

const query = { file: "selected.js", symbol: "selected" };

function fixture(lines: number[]) {
  const selected = decl(
    query.file,
    query.symbol,
    1,
  );

  const parent = decl(
    "consumer.js",
    "consumer",
    1,
  );

  const leaf = decl(
    "target.js",
    "run",
    1,
  );

  return project({
    [query.file]: [
      selected,
      ...lines.map((line) =>
        fact(
          query.file,
          "call",
          "run",
          line,
          {
            parent: selected.symbol,
            origin: { file: "target.js", symbol: leaf.symbol },
            args: [line === 4 ? "other" : "value"],
          },
        ),
      ),
      fact(
        query.file,
        "ref",
        "readOnly",
        5,
        { parent: selected.symbol },
      ),
    ],
    "consumer.js": [
      parent,
      ...lines.map((line) =>
        fact(
          "consumer.js",
          "call",
          query.symbol,
          line,
          {
            parent: parent.symbol,
            origin: { file: query.file, symbol: selected.symbol },
            args: [line === 4 ? "other" : "value"],
          },
        ),
      ),
    ],
    "target.js": [leaf],
  });
}

for (const { lines, grouped } of [
  { lines: [2], grouped: false },
  { lines: [2, 3, 4], grouped: true },
]) {
  for (const direction of ["incoming", "outgoing"] as const) {
    it(`renders ${direction} ${grouped ? "grouped" : "single"} places identically in both`, async () => {
      const graph = fixture(lines);

      const single = await runCardTool(
        graph,
        "context",
        {
          queries: [{ ...query, direction }],
        },
      );

      const both = await runCardTool(
        graph,
        "context",
        {
          queries: [{ ...query, direction: "both", more: "all" }],
        },
      );

      const block = single.slice(single.indexOf(`\n${direction} `)).trimEnd();
      assert.ok(both.includes(block), both);
      assert.doesNotMatch(both, /readOnly/);

      const incoming = direction === "incoming";
      const file = incoming ? "consumer.js" : "selected.js";
      const parent = incoming ? "consumer" : "selected";
      const callee = incoming ? "selected" : "run";
      const target = incoming ? "" : " · → run target.js:1";

      assert.deepEqual(
        block.split("\n").slice(2),
        grouped
          ? [
              ` ${file}`,
              `  ${parent}:1`,
              `   2 3 call ${callee} · args value${target}`,
              `   4 call ${callee} · args other${target}`,
            ]
          : [` ${file}:2 call ${callee} · args value${target} · ${parent}:1`],
      );
    });
  }
}

it("keeps one combined cursor across both blocks and rebuilds it after cache expiry", async () => {
  const graph = fixture([2, 3, 4]);
  setCardLimits(graph, { CONTEXT_LIST: 2 });

  const args = { queries: [query] };

  const first = await runCardTool(
    graph,
    "context",
    args,
  );

  assert.match(first, /^selection 0\+2\/6 partial$/m);
  assert.match(first, /^ consumer\.js:2 call selected/m);
  assert.match(first, /^ selected\.js:2 call run/m);

  const pages = first.split("\n").filter((line) => line.startsWith("page "));

  assert.equal(pages.length, 1);

  const next = parseMcpCall(pages[0]!.slice(5));
  assert.ok(!("error" in next));

  const builds = cardBuildCount(graph);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.equal(cardBuildCount(graph), builds);
  assert.match(rest, /^ consumer\.js:3 call selected · args value/m);
  assert.match(rest, /^ selected\.js:3 call run · args value/m);
  assert.match(rest, /^selection 2\+2\/6 partial$/m);

  const tail = rest.split("\n").find((line) => line.startsWith("page "));

  assert.ok(tail);

  const last = parseMcpCall(tail.slice(5));
  assert.ok(!("error" in last));

  const end = await runCardTool(
    graph,
    last.tool,
    last.args,
  );

  assert.match(end, /^ consumer\.js:4 call selected · args other/m);
  assert.match(end, /^ selected\.js:4 call run · args other/m);
  assert.doesNotMatch(end, /\.js:[23] call|^page /m);

  ageCardCache(graph, 0);

  assert.equal(
    await runCardTool(
      graph,
      next.tool,
      next.args,
    ),
    rest,
  );

  assert.equal(cardBuildCount(graph), builds + 1);
});

it("keeps distinct addresses for outgoing methods with the same name and line", () => {
  const sources = {
    [query.file]: "function selected(a, b) {\n  a.run();\n  b.run();\n}",
    "target.js": "class A { run() {} } class B { run() {} }",
  };

  return withFiles(sources, async (root) => {
    const graph = graphFromSources(root, sources);

    const methods = graph.factsMap["target.js"]!.facts.filter(
      (row) => row.role === "decl" && row.name === "run",
    );

    const calls = graph.factsMap[query.file]!.facts.filter(
      (row) => row.role === "call",
    );

    assert.equal(methods.length, 2);
    assert.equal(calls.length, 2);

    for (const [index, call] of calls.entries()) {
      call.origin = { file: "target.js", symbol: methods[index]!.symbol };
    }

    const text = await runCardTool(
      graph,
      "context",
      {
        queries: [{ ...query, direction: "outgoing" }],
      },
    );

    assert.match(text, /^   2:\d+ call a\.run · → run target\.js:1:11$/m);
    assert.match(text, /^   3:\d+ call b\.run · → run target\.js:1:32$/m);
  });
});
