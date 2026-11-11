import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool as deliverCardTool } from "./dispatch.ts";
import {
  collectDelivery as runCardTool,
  deliveryPart,
} from "./context-delivery-fixture.ts";
import { parseMcpCall } from "./cli/parse-call.ts";
import { ageCardCache } from "./facts-query/model-cache.ts";
import { decl, fact, project } from "./facts-query/card/fixture.ts";
import { setCardLimits } from "./facts-query/card/shared/limits.ts";
import { withFiles } from "./facts-query/card/fixture.ts";
import { extractFacts } from "../code-index/lang/index.ts";
import { indexFromMaps } from "./load.ts";
import { mapGraph } from "./facts-query/card/repo-groups/fixture.ts";

function callersFixture(count = 5) {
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

function continuation(text: string) {
  const line = text
    .split("\n")
    .map((row) => row.trimStart())
    .find((row) => row.startsWith("page "));

  assert.ok(line, text);

  const parsed = parseMcpCall(line.slice(5));

  assert.ok(!("error" in parsed));

  return parsed;
}

function consumers(text: string) {
  return [...text.matchAll(/^\s*(b\d+\.js)(?::|\s|$)/gm)].map(
    (match) => match[1],
  );
}

it("continues callers without repeating sites, independently of model cache", async () => {
  const graph = callersFixture();
  const args = { queries: [{ file: "a.js", symbol: "foo" }] };

  const first = await runCardTool(
    graph,
    "callers",
    args,
  );

  const next = continuation(first);

  ageCardCache(graph, 0);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  const fresh = callersFixture();

  assert.deepEqual(consumers(first), ["b0.js", "b1.js"]);
  assert.deepEqual(consumers(rest), ["b2.js", "b3.js", "b4.js"]);
  assert.match(first, /selection .*total 5.*shown 2.*remaining 3/);
  assert.match(rest, /selection .*total 5.*shown 3.*remaining 0.*complete/);
  assert.doesNotMatch(rest, /^page /m);

  assert.equal(
    await runCardTool(
      graph,
      next.tool,
      next.args,
    ),
    rest,
  );

  assert.equal(
    await runCardTool(
      fresh,
      next.tool,
      next.args,
    ),
    rest,
  );

  const all = await runCardTool(
    graph,
    "callers",
    {
      queries: [{ file: "a.js", symbol: "foo", more: "all" }],
    },
  );

  assert.equal(consumers(all).length, 5);
});

it("handles empty, exact, last and exhausted pages and rejects obsolete cursors", async () => {
  for (const count of [0, 1, 2]) {
    const text = await runCardTool(
      callersFixture(count),
      "callers",
      {
        queries: [{ file: "a.js", symbol: "foo" }],
      },
    );

    assert.equal(consumers(text).length, count);
    assert.match(text, /remaining 0.*complete/);
    assert.doesNotMatch(text, /^page /m);
  }

  const graph = callersFixture(3);
  const query = { file: "a.js", symbol: "foo" };

  const first = await runCardTool(
    graph,
    "callers",
    { queries: [query] },
  );

  const next = continuation(first);
  const selection = (next.args.queries as Record<string, unknown>[])[0];

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.deepEqual(consumers(rest), ["b2.js"]);

  const fields = String(selection.more).split(".");

  const altered = (offset: number) => ({
    queries: [
      {
        ...selection,
        more: fields
          .map((field, index) => (index === 2 ? String(offset) : field))
          .join("."),
      },
    ],
  });

  const exhausted = await runCardTool(
    graph,
    "callers",
    altered(3),
  );

  assert.match(exhausted, /start 3.*shown 0.*remaining 0.*complete/);
  assert.doesNotMatch(exhausted, /^page /m);

  assert.match(
    await runCardTool(
      graph,
      "callers",
      altered(4),
    ),
    /^invalid-input:/,
  );

  const spaced = { queries: [{ ...selection, more: ` ${selection.more} ` }] };

  assert.equal(
    await runCardTool(
      graph,
      "callers",
      spaced,
    ),
    rest,
  );

  const obsolete =
    "page:" +
    Buffer.from(
      JSON.stringify({
        version: 1,
        query: Buffer.from(fields[1]!, "base64url").toString("hex"),
        offset: 2,
        rows: Buffer.from(fields[4]!, "base64url").toString("hex"),
      }),
    ).toString("base64url");

  const changed = await runCardTool(
    graph,
    "callers",
    {
      queries: [{ ...query, more: obsolete }],
    },
  );

  assert.match(changed, /^invalid-input:.*Unsupported continuation format/);
});

it("continues find, dead, callees and a shape form with disjoint places", async () => {
  const files = Object.fromEntries(
    Array.from({ length: 5 }, (_, index) => [
      `b${index}.js`,
      [
        decl(
          `b${index}.js`,
          "foo",
          1,
        ),
      ],
    ]),
  );

  for (const method of ["find", "dead"] as const) {
    const graph = project(files);

    setCardLimits(graph, { FIND_NAME: 2, DEAD_LIST: 2 });

    const first = await runCardTool(
      graph,
      method,
      {
        queries: [method === "find" ? { name: "foo" } : { src: "." }],
      },
    );

    const next = continuation(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.deepEqual(consumers(first), ["b0.js", "b1.js"]);
    assert.deepEqual(consumers(rest), ["b2.js", "b3.js", "b4.js"]);
    assert.doesNotMatch(rest, /^page /m);
  }

  const shape = callersFixture();

  setCardLimits(shape, { SHAPE_FORM_LINES: 2 });

  const first = await runCardTool(
    shape,
    "shape",
    { queries: [{ name: "foo" }] },
  );

  const next = continuation(first);

  const rest = await runCardTool(
    shape,
    next.tool,
    next.args,
  );

  assert.deepEqual(consumers(first), ["b0.js", "b1.js"]);
  assert.deepEqual(consumers(rest), ["b2.js", "b3.js", "b4.js"]);

  const host = decl(
    "host.js",
    "host",
    1,
  );

  const graph = project({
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

  setCardLimits(graph, { CALLEES_LIST: 2 });

  const calls = await runCardTool(
    graph,
    "callees",
    {
      queries: [{ file: "host.js", symbol: "host" }],
    },
  );

  const page = continuation(calls);

  const remainder = await runCardTool(
    graph,
    page.tool,
    page.args,
  );

  assert.match(calls, /leaf0/);
  assert.match(calls, /leaf1/);
  assert.doesNotMatch(remainder, /leaf[01]/);
  assert.match(remainder, /leaf2/);
  assert.match(remainder, /leaf4/);
});

it("continues only the selected map section with its original query", async () => {
  const graph = indexFromMaps([mapGraph("one"), mapGraph("two")], {
    root: "/fixture",
    version: "one",
  });

  setCardLimits(graph, { MAP_DOORS: 1 });

  const first = await runCardTool(
    graph,
    "map",
    {
      queries: [{ prefix: "src/area" }],
    },
  );

  const next = continuation(first);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(first, /neighbors/);
  assert.match(rest, /\ntwo\n/);
  assert.doesNotMatch(rest, /\none\n|neighbors|inside|hotspot|open callers/);
  assert.doesNotMatch(rest, /^page /m);
});

it("keeps distinct occurrences on one line across a page boundary", async () => {
  const sources = {
    "target.js": "export function target() {}\n",
    "b.js": "function run() {\n target(); target(); target();\n}\n",
  };

  await withFiles(sources, async (root, abs) => {
    const files = Object.fromEntries(
      Object.entries(sources).map(([file, code]) => [
        file,
        { absPath: abs[file], facts: extractFacts(code, file).facts },
      ]),
    );

    const target = files["target.js"].facts.find((row) => row.role === "decl")!;

    for (const row of files["b.js"].facts) {
      if (row.role === "call")
        row.origin = { file: "target.js", symbol: target.symbol };
    }

    const graph = project(files, root);

    setCardLimits(graph, { CALLERS_LIST: 2 });

    const first = await runCardTool(
      graph,
      "callers",
      {
        queries: [{ file: "target.js", symbol: "target" }],
      },
    );

    const next = continuation(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    const columns = (text: string) =>
      [...text.matchAll(/\b2:(\d+)\b/g)].map((match) => match[1]);

    assert.equal(columns(first).length, 2);
    assert.equal(columns(rest).length, 1);
    assert.equal(new Set([...columns(first), ...columns(rest)]).size, 3);
  });
});

it("preserves a legacy file subset when the response budget creates its continuation", async () => {
  const calls = Array.from(
    { length: 2000 },
    (_, index) => ` target(${index});`,
  ).join("\n");

  const sources = {
    "target.js": "export function target() {}\n",
    "b.js": `function run() {\n${calls}\n}\n`,
    "other.js": "target();\n",
  };

  await withFiles(sources, async (root, abs) => {
    const files = Object.fromEntries(
      Object.entries(sources).map(([file, code]) => [
        file,
        { absPath: abs[file], facts: extractFacts(code, file).facts },
      ]),
    );

    const target = files["target.js"].facts.find((row) => row.role === "decl")!;

    for (const body of Object.values(files)) {
      for (const row of body.facts) {
        if (row.role === "call")
          row.origin = { file: "target.js", symbol: target.symbol };
      }
    }

    const graph = project(files, root);
    const query = { file: "target.js", symbol: "target", more: "b.js" };

    const batch = await deliverCardTool(
      graph,
      "callers",
      { queries: Array.from({ length: 8 }, () => query) },
    );

    const first = batch.split(/^\[2\]\n/m)[0];
    const next = continuation(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.ok(batch.length <= 64_000);
    assert.doesNotMatch(rest, /other.js/);

    const complete = deliveryPart(first.replace(/^\[1\]\n/, "")) + rest;

    assert.match(complete, /selection "b.js".*total 2000/);
    assert.match(complete, /remaining 0.*complete/);

    const locations = (text: string) =>
      text.split("\n").flatMap((line) => {
        const list = line.match(
          /^\s*(?:b\.js:)?(\d+:\d+(?: \d+:\d+)*)(?=\s|$)/,
        )?.[1];

        return [...(list ?? "").matchAll(/(\d+):(\d+)/g)].map((match) => [
          Number(match[1]),
          Number(match[2]),
        ]);
      });

    assert.deepEqual(
      locations(complete),
      Array.from({ length: 2000 }, (_, index) => [index + 2, 2]),
    );
  });
});

it("bounds large replies and makes progress until every consumer is returned once", async () => {
  const sources: Record<string, string> = {
    "target.js": "export function target() { return 1; }\n",
  };

  for (let index = 0; index < 120; index++) {
    sources[`b${index}.js`] =
      `function consume${index}() {\n  return target() + '${"x".repeat(1750)}';\n}\n`;
  }

  await withFiles(sources, async (root, abs) => {
    const files = Object.fromEntries(
      Object.entries(sources).map(([file, code]) => [
        file,
        { absPath: abs[file], facts: extractFacts(code, file).facts },
      ]),
    );

    const target = files["target.js"].facts.find(
      (row) => row.role === "decl" && row.name === "target",
    )!;

    for (const body of Object.values(files)) {
      for (const row of body.facts) {
        if (row.role === "call")
          row.origin = { file: "target.js", symbol: target.symbol };
      }
    }

    const graph = project(files, root);
    const fragments: string[] = [];

    let query = {
      tool: "callers",
      args: { queries: [{ file: "target.js", symbol: "target" }] } as Record<
        string,
        unknown
      >,
    };

    let pages = 0;

    for (;;) {
      const text = await deliverCardTool(
        graph,
        query.tool,
        query.args,
      );

      assert.ok(text.length <= 16_000);
      fragments.push(deliveryPart(text));

      pages++;

      if (!/^page /m.test(text)) break;

      assert.ok(pages < 100);
      query = continuation(text);
    }

    const complete = fragments.join("");
    const places = consumers(complete);

    assert.equal(places.length, 120);
    assert.equal(new Set(places).size, 120);
    assert.equal((complete.match(/^source b\d+\.js:1-3$/gm) ?? []).length, 120);
    assert.equal((complete.match(/x{1750}/g) ?? []).length, 120);
    assert.ok(pages >= 3);
    assert.doesNotMatch(complete, /context limited|source-omitted/);
  });
});

it("binds a continuation to the query and publication and rejects malformed tokens", async () => {
  const graph = callersFixture();

  const first = await runCardTool(
    graph,
    "callers",
    {
      queries: [{ file: "a.js", symbol: "foo" }],
    },
  );

  const next = continuation(first);
  const query = (next.args.queries as Record<string, unknown>[])[0];

  assert.match(
    await runCardTool(
      graph,
      "callers",
      {
        queries: [{ ...query, symbol: "other" }],
      },
    ),
    /^view-changed:/,
  );

  assert.match(
    await runCardTool(
      graph,
      "callers",
      {
        queries: [{ ...query, more: "page:broken" }],
      },
    ),
    /^invalid-input:/,
  );

  graph.meta.version = "two";

  assert.match(
    await runCardTool(
      graph,
      next.tool,
      next.args,
    ),
    /^view-changed:/,
  );
});
