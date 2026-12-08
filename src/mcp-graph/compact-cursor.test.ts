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
import { cardBuildCount } from "./facts-query/model-cache.ts";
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
  setCardLimits(graph, { CONTEXT_LIST: 2 });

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
    {
      tool: "context",
      graph: usage,
      query: { file: "a.js", symbol: "foo", direction: "incoming" },
    },
    {
      tool: "context",
      graph: outgoing,
      query: { file: "host.js", symbol: "host", direction: "outgoing" },
    },
    { tool: "find", graph: points, query: { name: "foo", raw: true } },
    { tool: "dead", graph: points, query: { src: "." } },
    { tool: "map", graph: area, query: { prefix: "src/area" } },
  ];

  for (const { tool, graph, query } of cases) {
    graph.meta.version = "one";

    setCardLimits(graph, {
      CONTEXT_INCOMING_LIST: 2,
      CONTEXT_OUTGOING_LIST: 2,
      FIND_NAME: 2,
      DEAD_LIST: 2,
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

it("rejects the external view field for all tools before index access", async () => {
  const queries: Record<ToolName, Record<string, unknown>> = {
    context: { file: "a.js", symbol: "foo" },
    find: { name: "foo" },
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

it("pages both context directions once through a shared selection", async () => {
  const file = "a.js";

  const target = decl(
    file,
    "target",
    1,
  );

  const graph = project({
    [file]: [
      target,
      ...["alpha", "beta", "gamma"].map((name, index) =>
        fact(
          file,
          "call",
          name,
          index + 2,
          { parent: target.symbol },
        ),
      ),
    ],
    "b.js": [2, 3, 4].map((line) =>
      fact(
        "b.js",
        "call",
        "target",
        line,
        { origin: { file, symbol: target.symbol } },
      ),
    ),
  });

  setCardLimits(graph, {
    CONTEXT_LIST: 1,
    CONTEXT_INCOMING_LIST: 1,
    CONTEXT_OUTGOING_LIST: 1,
  });

  const query = { file, symbol: "target" };

  const before = cardBuildCount(graph);

  let card = await runCardTool(
    graph,
    "context",
    { queries: [query] },
  );

  const expected = [
    "b.js:2 call target",
    "a.js:2 call alpha · unresolved · target:1",
    "b.js:3 call target",
    "a.js:3 call beta · unresolved · target:1",
    "b.js:4 call target",
    "a.js:4 call gamma · unresolved · target:1",
  ];

  for (const [index, relation] of expected.entries()) {
    assert.match(card, /^incoming 3 files=\d+$/m);
    assert.match(card, /^outgoing 3$/m);

    assert.deepEqual(
      card.split("\n").filter((line) => /^ [ab]\.js:\d+ call /.test(line)),
      [` ${relation}`],
    );

    const tails = pages(card);

    if (index === expected.length - 1) {
      assert.equal(tails.length, 0);
      continue;
    }

    assert.equal(tails.length, 1);
    const selection = tails[0]!;

    const [args] = selection.args.queries as [
      { direction: string; more: string },
    ];

    assert.equal(selection.tool, "context");
    assert.equal(args.direction, "both");
    assert.equal(readContinuation(args.more)?.offset, index + 1);

    if (index === 0)
      assert.match(
        await runCardTool(
          graph,
          "context",
          { queries: [{ ...args, direction: "incoming" }] },
        ),
        /^view-changed:/,
      );

    card = await runCardTool(
      graph,
      selection.tool,
      selection.args,
    );
  }

  assert.equal(cardBuildCount(graph) - before, 1);

  for (const [direction, counter] of [
    ["incoming", /^incoming 3 files=1$/m],
    ["outgoing", /^outgoing 3$/m],
  ] as const) {
    const filtered = await runCardTool(
      graph,
      "context",
      { queries: [{ ...query, direction }] },
    );

    assert.match(filtered, counter);
    assert.equal(pages(filtered).length, 1);
  }
});

it("counts a recursive call in both directions and delivers its place once", async () => {
  const file = "a.js";

  const target = decl(
    file,
    "target",
    1,
  );

  const graph = project({
    [file]: [
      target,
      fact(
        file,
        "call",
        "target",
        2,
        {
          parent: target.symbol,
          origin: { file, symbol: target.symbol },
        },
      ),
    ],
  });

  setCardLimits(graph, { CONTEXT_LIST: 1 });

  const text = await runCardTool(
    graph,
    "context",
    { queries: [{ file, symbol: "target" }] },
  );

  assert.match(text, /^incoming 1 files=\d+$/m);
  assert.match(text, /^outgoing 1$/m);
  assert.match(text, /a\.js:2 call target .*also outgoing/m);
  assert.equal((text.match(/^ a\.js:2 call target/gm) ?? []).length, 1);
  assert.equal(pages(text).length, 0);
});

it("keeps project calls visible ahead of test and unresolved rows in the context card", async () => {
  const file = "target.js";

  const target = decl(
    file,
    "target",
    1,
    { signature: "target()" },
  );

  const helper = decl(
    "helper.js",
    "helper",
    1,
  );

  const origin = { file, symbol: target.symbol };

  const graph = project({
    "a.test.js": {
      tag: "test",
      facts: Array.from({ length: 9 }, (_, index) =>
        fact(
          "a.test.js",
          "call",
          "target",
          index + 1,
          { origin },
        ),
      ),
    },
    [file]: [
      target,
      ...Array.from({ length: 9 }, (_, index) =>
        fact(
          file,
          "call",
          "unknown",
          index + 2,
          { parent: target.symbol },
        ),
      ),
      fact(
        file,
        "call",
        "helper",
        20,
        {
          origin: { file: "helper.js", symbol: helper.symbol },
          parent: target.symbol,
        },
      ),
    ],
    "helper.js": [helper],
    "z.js": [
      fact(
        "z.js",
        "call",
        "target",
        1,
        { origin },
      ),
    ],
  });

  setCardLimits(graph, { CONTEXT_LIST: 2 });

  const card = await runCardTool(
    graph,
    "context",
    { queries: [{ file, symbol: "target" }] },
  );

  assert.match(card, /^target\(\)$/m);
  assert.match(card, /^incoming 10 files=\d+$/m);
  assert.match(card, /z\.js:1 call target/);
  assert.match(card, /^outgoing 10$/m);

  assert.match(card, /target\.js:20 call helper · → helper helper\.js:1/);

  assert.doesNotMatch(card, /^\[SOURCE\]/m);

  assert.match(card, /^selection 0\+2\/20 partial/m);
  assert.equal(pages(card).length, 1);
});

it("pages every usage in production call files before other production files and tests", async () => {
  const file = "target.js";

  const target = decl(
    file,
    "target",
    1,
  );

  const origin = { file, symbol: target.symbol };
  const entry = "z-entry.js";
  const types = "a-types.ts";
  const spec = "00-target.test.js";

  const graph = project({
    [file]: [target],
    [spec]: {
      tag: "test",
      facts: [
        fact(
          spec,
          "call",
          "target",
          1,
          { origin },
        ),
      ],
    },
    [types]: [
      fact(
        types,
        "type",
        "target",
        1,
        { origin },
      ),
    ],
    [entry]: [
      fact(
        entry,
        "call",
        "target",
        1,
        { origin },
      ),
      fact(
        entry,
        "ref",
        "target",
        2,
        { origin },
      ),
    ],
  });

  setCardLimits(graph, { CONTEXT_LIST: 2, CONTEXT_INCOMING_LIST: 2 });

  for (const direction of ["incoming", "both"] as const) {
    const first = await runCardTool(
      graph,
      "context",
      {
        queries: [{ file, symbol: "target", direction }],
      },
    );

    assert.match(first, /selection 0\+2\/4 partial/);

    assert.match(first, /^ z-entry\.js\n  1 call target\n  2 read target$/m);

    assert.doesNotMatch(first, /a-types\.ts|00-target\.test\.js/);

    const [next] = pages(first);
    assert.ok(next, first);

    const continuation = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.ok(continuation.includes(types), continuation);
    assert.doesNotMatch(continuation, /z-entry\.js/);

    assert.ok(
      continuation.indexOf(spec) > continuation.indexOf(types),
      continuation,
    );

    assert.equal(pages(continuation).length, 0);
  }
});

it("validates compact fields canonically and rejects the previous cursor format", async () => {
  const graph = consumers();

  const first = await runCardTool(
    graph,
    "context",
    { queries: [{ file: "a.js", symbol: "foo" }] },
  );

  const tail = pages(first)[0]!;
  const selection = (tail.args.queries as Record<string, unknown>[])[0]!;
  const fields = String(selection.more).split(".");
  const legacy = readContinuation(String(selection.more))!;

  assert.match(
    await runCardTool(
      consumers(6),
      "context",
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
      "context",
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
        "context",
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
