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

function incomingFixture(count = 5) {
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
  setCardLimits(graph, { CONTEXT_LIST: 2 });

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
  return [...text.matchAll(/^\s*(?:call [^·]+ · )?(b\d+\.js)(?::|\s|$)/gm)].map(
    (match) => match[1],
  );
}

it("continues context without repeating sites, independently of model cache", async () => {
  const graph = incomingFixture();
  const args = { queries: [{ file: "a.js", symbol: "foo" }] };

  const first = await runCardTool(
    graph,
    "context",
    args,
  );

  const next = continuation(first);

  ageCardCache(graph, 0);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  const fresh = incomingFixture();

  assert.deepEqual(consumers(first), ["b0.js", "b1.js"]);
  assert.deepEqual(consumers(rest), ["b2.js", "b3.js"]);
  assert.match(first, /selection\b 0\+2\/5 partial/m);
  assert.match(rest, /^selection 2\+2\/5 partial$/m);
  const finalPage = continuation(rest);

  const last = await runCardTool(
    graph,
    finalPage.tool,
    finalPage.args,
  );

  assert.deepEqual(consumers(last), ["b4.js"]);
  assert.doesNotMatch(last, /^page /m);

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
    "context",
    {
      queries: [{ file: "a.js", symbol: "foo", more: "all" }],
    },
  );

  assert.equal(consumers(all).length, 5);
});

it("handles empty, exact, last and exhausted pages and rejects obsolete cursors", async () => {
  for (const count of [0, 1, 2]) {
    const text = await runCardTool(
      incomingFixture(count),
      "context",
      {
        queries: [{ file: "a.js", symbol: "foo" }],
      },
    );

    assert.equal(consumers(text).length, count);
    assert.doesNotMatch(text, /^selection\b/m);
    assert.doesNotMatch(text, /^page /m);
  }

  const graph = incomingFixture(3);
  const query = { file: "a.js", symbol: "foo" };

  const first = await runCardTool(
    graph,
    "context",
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
    "context",
    altered(3),
  );

  assert.doesNotMatch(exhausted, /^selection\b/m);
  assert.doesNotMatch(exhausted, /^page /m);

  assert.match(
    await runCardTool(
      graph,
      "context",
      altered(4),
    ),
    /^invalid-input:/,
  );

  const spaced = { queries: [{ ...selection, more: ` ${selection.more} ` }] };

  assert.equal(
    await runCardTool(
      graph,
      "context",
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
    "context",
    {
      queries: [{ ...query, more: obsolete }],
    },
  );

  assert.match(changed, /^invalid-input:.*Unsupported continuation format/);
});

it("continues find, dead and context with disjoint places", async () => {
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

    assert.deepEqual(
      consumers(first),
      method === "dead" ? ["b0.js"] : ["b0.js", "b1.js"],
    );

    assert.deepEqual(
      consumers(rest),
      method === "dead"
        ? ["b1.js", "b2.js", "b3.js", "b4.js"]
        : ["b2.js", "b3.js", "b4.js"],
    );

    assert.doesNotMatch(rest, /^page /m);
  }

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

  setCardLimits(graph, { CONTEXT_OUTGOING_LIST: 2 });

  const calls = await runCardTool(
    graph,
    "context",
    {
      queries: [{ file: "host.js", symbol: "host", direction: "outgoing" }],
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
  assert.match(remainder, /leaf3/);
  assert.match(remainder, /leaf4/);
  assert.doesNotMatch(remainder, /^page /m);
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
  assert.match(rest, /\nrepo two\n/);

  assert.doesNotMatch(
    rest,
    /\nrepo one\n|neighbors|inside|hotspot|open context/,
  );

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

    setCardLimits(graph, { CONTEXT_LIST: 2 });

    const first = await runCardTool(
      graph,
      "context",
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

it("preserves all grouped occurrences across a delivery continuation", async () => {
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

    const query = {
      file: "target.js",
      symbol: "target",
      more: "all",
      direction: "incoming",
    };

    const batch = await deliverCardTool(
      graph,
      "context",
      { queries: Array.from({ length: 8 }, () => query) },
    );

    const first = batch.split(/^\[2\]\n/m)[0];
    const next = continuation(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.ok(batch.length <= 8 * 11_000);
    const complete = deliveryPart(first.replace(/^\[1\]\n/, "")) + rest;

    assert.match(complete, /other\.js/);
    assert.doesNotMatch(complete, /^selection\b/m);

    const locations = complete.split("\n").flatMap((line) => {
      const positions = line.match(
        /^\s*(?:b\.js:)?(\d+:\d+(?: \d+:\d+)*)(?=\s|$)/,
      )?.[1];

      return [...(positions ?? "").matchAll(/(\d+):(\d+)/g)].map((match) => [
        Number(match[1]),
        Number(match[2]),
      ]);
    });

    assert.deepEqual(
      locations,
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
      tool: "context",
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
    assert.equal((complete.match(/^\[SOURCE\] b\d+\.js$/gm) ?? []).length, 120);
    assert.equal((complete.match(/x{1750}/g) ?? []).length, 120);
    assert.ok(pages >= 3);
    assert.doesNotMatch(complete, /context limited|source-omitted/);
  });
});

it("binds a continuation to the query and publication and rejects malformed tokens", async () => {
  const graph = incomingFixture();

  const first = await runCardTool(
    graph,
    "context",
    {
      queries: [{ file: "a.js", symbol: "foo" }],
    },
  );

  const next = continuation(first);
  const query = (next.args.queries as Record<string, unknown>[])[0];

  assert.match(
    await runCardTool(
      graph,
      "context",
      {
        queries: [{ ...query, symbol: "other" }],
      },
    ),
    /^view-changed:/,
  );

  assert.match(
    await runCardTool(
      graph,
      "context",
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
