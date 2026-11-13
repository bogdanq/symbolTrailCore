import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool, TOOL_NAMES, type ToolName } from "./dispatch.ts";
import { parseMcpCall } from "./cli/parse-call.ts";
import { answerView } from "./answer-context.ts";
import { toolInputSchemas } from "./tool-input.ts";
import { decl, fact, project } from "./facts-query/card/fixture.ts";
import { setCardLimits } from "./facts-query/card/shared/limits.ts";
import { readContinuation } from "./facts-query/card/shared/continuation.ts";
import { indexFromMaps } from "./load.ts";
import { mapGraph } from "./facts-query/card/repo-groups/fixture.ts";

function pages(text: string) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("page "))
    .map((line) => {
      const call = parseMcpCall(line.slice(5));
      assert.ok(!("error" in call), line);

      return call;
    });
}

function consumers(count = 5) {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const graph = project({
    "a.js": [target],
    ...Object.fromEntries(
      Array.from({ length: count }, (_, index) => [
        `b${index}.js`,
        [
          fact(
            `b${index}.js`,
            "call",
            "foo",
            1,
            {
              origin: { file: "a.js", symbol: target.symbol },
              args: [],
            },
          ),
        ],
      ]),
    ),
  });

  graph.meta.version = "one";
  setCardLimits(graph, { CALLERS_LIST: 2 });

  return graph;
}

it("publishes compact continuations for all paged cards without an external view", async () => {
  const usage = consumers();

  const host = decl(
    "host.js",
    "host",
    1,
  );

  const outgoing = project({
    "host.js": [
      host,
      ...Array.from({ length: 5 }, (_, index) =>
        fact(
          "host.js",
          "call",
          `leaf${index}`,
          index + 2,
          { parent: host.symbol },
        ),
      ),
    ],
  });

  const points = project(
    Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => [
        `p${index}.js`,
        [
          decl(
            `p${index}.js`,
            "foo",
            1,
          ),
        ],
      ]),
    ),
  );

  const area = indexFromMaps(["A", "B", "C"].map(mapGraph), {
    root: "/fixture",
    version: "one",
  });

  const cases = [
    { tool: "callers", graph: usage, query: { file: "a.js", symbol: "foo" } },
    {
      tool: "callees",
      graph: outgoing,
      query: { file: "host.js", symbol: "host" },
    },
    { tool: "find", graph: points, query: { name: "foo", raw: true } },
    { tool: "dead", graph: points, query: { src: "." } },
    { tool: "shape", graph: usage, query: { name: "foo" } },
    { tool: "map", graph: area, query: { prefix: "src/area" } },
  ];

  for (const { tool, graph, query } of cases) {
    graph.meta.version = "one";

    setCardLimits(graph, {
      CALLERS_LIST: 2,
      CALLEES_LIST: 2,
      FIND_NAME: 2,
      DEAD_LIST: 2,
      SHAPE_FORM_LINES: 2,
      MAP_DOORS: 2,
      MAP_NEIGHBORS: 2,
      MAP_INSIDE: 2,
      MAP_HOTSPOT: 2,
    });

    const first = await runCardTool(
      graph,
      tool,
      { queries: [query] },
    );

    const tails = pages(first);

    assert.equal(
      tails.length,
      tool === "map" ? 4 : 1,
      first,
    );

    for (const tail of tails) {
      const selection = (tail.args.queries as Record<string, unknown>[])[0]!;
      assert.ok(!("view" in selection));
      const token = String(selection.more);
      const fields = token.split(".");
      assert.equal(fields.length, 5);
      assert.equal(fields[0], "page:2");

      assert.equal(
        Buffer.from(fields[1]!, "base64url").toString("hex"),
        answerView(
          graph,
          tail.tool,
          selection,
        ),
      );

      assert.equal(Buffer.from(fields[4]!, "base64url").length, 32);

      const rest = await runCardTool(
        graph,
        tail.tool,
        tail.args,
      );

      assert.doesNotMatch(rest, /^(?:invalid-input|view-changed):/);
      assert.doesNotMatch(rest, /^selection\b/m);
      assert.equal(readContinuation(token)?.offset, 2);
      graph.meta.version = "two";

      assert.match(
        await runCardTool(
          graph,
          tail.tool,
          tail.args,
        ),
        /^view-changed:/,
      );

      graph.meta.version = "one";
    }
  }
});

it("rejects the external view field for all eight tools before index access", async () => {
  const queries: Record<ToolName, Record<string, unknown>> = {
    callers: { file: "a.js" },
    callees: { file: "a.js", symbol: "foo" },
    find: { name: "foo" },
    shape: { name: "foo" },
    cycles: {},
    dead: { src: "." },
    review: { files: ["a.js"] },
    map: { prefix: "src" },
  };

  const graph = project({});

  for (const tool of TOOL_NAMES) {
    assert.ok(
      !Object.keys(toolInputSchemas[tool].shape.queries.element.shape).includes(
        "view",
      ),
    );

    assert.match(
      await runCardTool(
        graph,
        tool,
        { queries: [{ ...queries[tool], view: "old" }] },
      ),
      /^invalid-input:/,
    );
  }
});

it("validates compact fields canonically and rejects the previous cursor format", async () => {
  const graph = consumers();

  const first = await runCardTool(
    graph,
    "callers",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  const tail = pages(first)[0]!;
  const selection = (tail.args.queries as Record<string, unknown>[])[0]!;
  const fields = String(selection.more).split(".");
  const legacy = readContinuation(String(selection.more))!;

  assert.match(
    await runCardTool(
      consumers(6),
      "callers",
      tail.args,
    ),
    /^view-changed:/,
  );

  const old =
    "page:" +
    Buffer.from(JSON.stringify({ ...legacy, version: 1 })).toString(
      "base64url",
    );

  assert.match(
    await runCardTool(
      graph,
      "callers",
      { queries: [{ ...selection, more: old }] },
    ),
    /^invalid-input:.*Unsupported continuation format/,
  );

  const replaceField = (index: number, value: string) =>
    fields.map((field, at) => (at === index ? value : field)).join(".");

  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

  const rows = fields[4]!;

  const noncanonical =
    rows.slice(0, -1) + alphabet[alphabet.indexOf(rows[rows.length - 1]!) + 1];

  const malformed = [
    fields.slice(0, -1).join("."),
    fields.join(".") + ".extra",
    replaceField(1, fields[1]!.slice(1)),
    replaceField(1, fields[1]! + "="),
    replaceField(2, "-1"),
    replaceField(2, "01"),
    replaceField(2, "1e2"),
    replaceField(2, "9007199254740992"),
    replaceField(3, "_w"),
    replaceField(4, noncanonical),
  ];

  for (const more of malformed) {
    assert.match(
      await runCardTool(
        graph,
        "callers",
        { queries: [{ ...selection, more }] },
      ),
      /^invalid-input:/,
      more,
    );
  }

  for (const offset of [0, 200, Number.MAX_SAFE_INTEGER]) {
    assert.equal(
      readContinuation(replaceField(2, String(offset)))?.offset,
      offset,
    );
  }
});

it("keeps separators, Unicode and the map scope intact across compact pages", async () => {
  const prefix = "src/area.层|with space";

  const graphs = ["A", "B", "C"].map((repo) => {
    const file = `${prefix}/a.js`;

    const target = decl(
      file,
      "target",
      1,
    );

    return {
      ...project({
        [file]: [target],
        [`${prefix}/use.js`]: [
          fact(
            `${prefix}/use.js`,
            "call",
            "target",
            1,
            { origin: { file, symbol: target.symbol } },
          ),
        ],
      }),
      repo,
    };
  });

  const graph = indexFromMaps(graphs, { root: "/fixture", version: "one" });
  setCardLimits(graph, { MAP_INSIDE: 2 });

  const first = await runCardTool(
    graph,
    "map",
    { queries: [{ prefix }] },
  );

  const next = pages(first)[0]!;
  const query = (next.args.queries as Record<string, unknown>[])[0]!;
  assert.equal(readContinuation(String(query.more))?.key, `inside\0${prefix}`);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.doesNotMatch(rest, /^selection\b/m);
});
