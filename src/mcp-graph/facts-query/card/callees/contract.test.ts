import { sourceRanges } from "../../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { it } from "node:test";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../../sqlite/store.ts";
import { runCardTool as deliverCard } from "../../../dispatch.ts";
import { collectDelivery as runCardTool } from "../../../context-delivery-fixture.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { ageCardCache } from "../../model-cache.ts";
import { decl, fact, project, withFiles } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";

function page(text: string) {
  const line = text.split("\n").find((row) => row.startsWith("page "));

  assert.ok(line, text);

  const parsed = parseMcpCall(line.slice(5));

  assert.ok(!("error" in parsed));

  return parsed;
}

function graphFromSources(
  sources: Record<string, string>,
  root: string,
  abs: Record<string, string>,
) {
  const files = Object.fromEntries(
    Object.entries(sources).map(([file, code]) => [
      file,
      { absPath: abs[file], facts: extractFacts(code, file).facts },
    ]),
  );

  const targets = new Map(
    Object.entries(files).flatMap(([file, body]) =>
      body.facts
        .filter((row) => row.role === "decl")
        .map((row) => [row.name, { file, symbol: row.symbol }] as const),
    ),
  );

  for (const body of Object.values(files)) {
    for (const row of body.facts) {
      if (row.role === "call") row.origin = targets.get(row.name);
    }
  }

  const graph = project(files, root);
  graph.meta.version = "callees-contract";

  return graph;
}

it("does not repeat definitions or selected bodies and introduces definitions first reached on the next page", () => {
  const sources = {
    "host.js":
      "function host(flag) {\n if (flag) first();\n first();\n second();\n}\n",
    "first.js": "function first() { return 1; }\n",
    "second.js": "function second() { return 2; }\n",
  };

  return withFiles(sources, async (root, abs) => {
    const graph = graphFromSources(
      sources,
      root,
      abs,
    );

    setCardLimits(graph, { CALLEES_LIST: 1 });

    const first = await runCardTool(
      graph,
      "callees",
      {
        queries: [{ file: "host.js", symbol: "host" }],
      },
    );

    assert.deepEqual(sourceRanges(first, "host.js"), ["source host.js:1-5"]);
    assert.match(first, /if \(flag\) first\(\)/);
    assert.match(first, /first function first\.js:1/);

    const next = page(first);
    ageCardCache(graph, 0);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.match(rest, /^host host\.js:1:10-5.*function host\(flag\)/m);
    assert.match(rest, /definitions=2.*new=1.*prior=1/);
    assert.match(rest, /second function second\.js:1/);
    assert.deepEqual(sourceRanges(rest, "second.js"), ["source second.js:1-1"]);
    assert.doesNotMatch(rest, /first function|source (?:host|first)\.js/);
    assert.doesNotMatch(rest, /^selection\b/m);

    assert.equal(
      await runCardTool(
        graph,
        next.tool,
        next.args,
      ),
      rest,
    );

    const fresh = graphFromSources(
      sources,
      root,
      abs,
    );

    assert.equal(
      await runCardTool(
        fresh,
        next.tool,
        next.args,
      ),
      rest,
    );
  });
});

for (const extension of ["js", "ts"]) {
  it(`keeps exact same-line calls disjoint and preserves page parity in maps and SQLite (${extension})`, () => {
    const host = `host.${extension}`;
    const target = `target.${extension}`;

    const sources = {
      [host]: "function host() { target(); target(); target(); }\n",
      [target]: "function target() { return 42; }\n",
    };

    return withFiles(sources, async (root, abs) => {
      const graph = graphFromSources(
        sources,
        root,
        abs,
      );

      const db = openIndex(`${root}/index.sqlite`);

      try {
        writeRepo(
          db,
          "app",
          {
            fileMap: graph.fileMap,
            factsMap: graph.factsMap,
            gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
            issueMap: { issues: {}, commit_issue: {} },
            chunkMap: { chunks: [] },
          },
          { root, at: "callees-contract" },
        );

        const sqlGraph = graphFromMaps(
          readFileSkeleton(db, "app"),
          {},
          { root },
        );

        sqlGraph.sql = { db, repo: "app" };

        const sql = indexFromMaps([sqlGraph], {
          root,
          version: "callees-contract",
        });

        sql.db = db;

        for (const source of [graph, sql])
          setCardLimits(source, { CALLEES_LIST: 1 });

        const query = { queries: [{ file: host, symbol: "host" }] };

        const first = await runCardTool(
          graph,
          "callees",
          query,
        );

        assert.equal(
          await runCardTool(
            sql,
            "callees",
            query,
          ),
          first,
        );

        const next = page(first);

        const rest = await runCardTool(
          graph,
          next.tool,
          next.args,
        );

        assert.equal(
          await runCardTool(
            sql,
            next.tool,
            next.args,
          ),
          rest,
        );

        const columns = (text: string) =>
          text
            .split("\n")
            .filter((row) => /^\s+(?:host\.(?:js|ts):)?1:\d+/.test(row))
            .flatMap((row) =>
              [
                ...row
                  .trimStart()
                  .split(/ {2,}/)[0]
                  .matchAll(/\b1:(\d+)/g),
              ].map((match) => match[1]),
            );

        assert.equal(
          columns(first).length,
          1,
          first,
        );

        assert.equal(
          columns(rest).length,
          2,
          rest,
        );

        assert.equal(new Set([...columns(first), ...columns(rest)]).size, 3);
        assert.match(rest, /definitions=1.*new=0.*prior=1/);
        assert.doesNotMatch(rest, /target function|^source /m);
        assert.doesNotMatch(rest, /function host\(\) \{/);
        assert.doesNotMatch(rest, /^selection\b/m);

        const all = await runCardTool(
          sql,
          "callees",
          {
            queries: [{ file: host, symbol: "host", more: "all" }],
          },
        );

        assert.doesNotMatch(all, /^selection\b/m);
        assert.match(all, /target function/);
      }

      finally {
        db.close();
      }
    });
  });
}

it("keeps a selected callee through delivery pagination and excludes other forms", async () => {
  const host = decl(
    "host.js",
    "host",
    1,
  );

  const graph = project({
    "host.js": [
      host,
      ...Array.from({ length: 2000 }, (_, index) =>
        fact(
          "host.js",
          "call",
          "run",
          index + 2,
          {
            parent: host.symbol,
            object: "worker",
          },
        ),
      ),
      fact(
        "host.js",
        "call",
        "run",
        2002,
        { parent: host.symbol, object: "other" },
      ),
    ],
  });

  graph.meta.version = "callees-contract";
  const query = { file: "host.js", symbol: "host", more: "worker.run" };

  const initial = await deliverCard(
    graph,
    "callees",
    {
      queries: Array.from({ length: 8 }, () => query),
    },
  );

  const initialFirst = initial.split(/^\[2\]\n/m)[0];
  assert.ok(initial.length <= 16_000, String(initial.length));
  assert.match(initialFirst, /more: "page:3\./);

  const batch = await runCardTool(
    graph,
    "callees",
    {
      queries: Array.from({ length: 8 }, () => query),
    },
  );

  const first = batch.split(/^\[2\]\n/m)[0];
  assert.doesNotMatch(first, /^selection "worker.run"/m);
  assert.doesNotMatch(first, /other\.run/);

  assert.doesNotMatch(first, /^selection "worker.run"/m);

  assert.doesNotMatch(first, /^page /m);

  const locations = (text: string) =>
    text
      .split("\n")
      .filter((line) => /^\s+\d+(?: \d+)*$/.test(line))
      .flatMap((line) => line.trim().split(" ").map(Number));

  assert.deepEqual(
    locations(first),
    Array.from({ length: 2000 }, (_, index) => index + 2),
  );
});

it("introduces identical definition paths in different repositories independently", async () => {
  const host = decl(
    "host.js",
    "host",
    1,
  );

  const target = decl(
    "target.js",
    "target",
    1,
  );

  const one = project({
    "host.js": [
      host,
      ...["one", "two"].map((repo, index) =>
        fact(
          "host.js",
          "call",
          "target",
          index + 2,
          {
            parent: host.symbol,
            origin: { file: "target.js", symbol: target.symbol, repo },
          },
        ),
      ),
    ],
    "target.js": [target],
  });

  const two = project({ "target.js": [target] });

  const graph = indexFromMaps(
    [
      { ...one, repo: "one" },
      { ...two, repo: "two" },
    ],
    {
      root: "/fixture",
      version: "callees-contract",
    },
  );

  setCardLimits(graph, { CALLEES_LIST: 1 });

  const first = await runCardTool(
    graph,
    "callees",
    {
      queries: [{ file: "host.js", symbol: "host", repo: "one" }],
    },
  );

  const next = page(first);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(first, /\n definitions\n  target function target\.js:1/);
  assert.match(first, /^repo one$/m);

  assert.equal(
    (first.match(/\brepo one\b/g) ?? []).length,
    2,
    first,
  );

  assert.doesNotMatch(first, /\nrepo two\n/);
  assert.match(rest, /definitions=1.*new=1.*prior=0/);
  assert.match(rest, /\nrepo two\n[\s\S]*target function target\.js:1/);
  assert.match(rest, /^   via target host\.js:3 repo one$/m);

  assert.equal(
    (rest.match(/\brepo one\b/g) ?? []).length,
    3,
    rest,
  );
});

it("delivers full callee context before continuing the next address page", () => {
  const calls = Array.from(
    { length: 130 },
    (_, index) => ` leaf(${index}, '${"x".repeat(1750)}');`,
  );

  const sources = { "host.js": `function host() {\n${calls.join("\n")}\n}\n` };

  return withFiles(sources, async (root, abs) => {
    const graph = graphFromSources(
      sources,
      root,
      abs,
    );

    const query = {
      queries: [{ file: "host.js", symbol: "host" }],
    };

    const initial = await deliverCard(
      graph,
      "callees",
      query,
    );

    assert.ok(initial.length <= 16_000, String(initial.length));
    assert.match(initial, /more: "page:3\./);

    const first = await runCardTool(
      graph,
      "callees",
      query,
    );

    assert.match(first, /selection\b 0\+100\/130 partial/m);
    assert.match(first, /^host host\.js:1:10-132.*function host\(\)/m);
    assert.deepEqual(sourceRanges(first, "host.js"), ["source host.js:1-132"]);
    assert.doesNotMatch(first, /context limited|source-omitted|truncated/);

    for (const call of calls) assert.ok(first.includes(call), call);

    const next = page(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.doesNotMatch(rest, /^selection\b/m);
    assert.doesNotMatch(rest, /^page /m);
    assert.doesNotMatch(rest, /context limited|source-omitted|truncated/);

    assert.doesNotMatch(rest, /^\[SOURCE\] host\.js(?::|$)/m);
  });
});

it("preserves parameter kinds, likely evidence and full arguments through delivery", async () => {
  const host = decl(
    "host.js",
    "host",
    1,
  );

  const callback = decl(
    "host.js",
    "callback",
    1,
    { declKind: "parameter", parent: host.symbol },
  );

  const graph = project({
    "host.js": [
      host,
      callback,
      ...Array.from({ length: 12 }, (_, index) =>
        fact(
          "host.js",
          "call",
          "callback",
          index + 2,
          {
            parent: host.symbol,
            origin: { file: "host.js", symbol: callback.symbol },
            likely: "any",
            args: ["x".repeat(1750)],
          },
        ),
      ),
    ],
  });

  const text = await runCardTool(
    graph,
    "callees",
    {
      queries: [{ file: "host.js", symbol: "host" }],
    },
  );

  assert.doesNotMatch(text, /^selection\b/m);
  assert.match(text, /callback parameter host\.js:1/);
  assert.match(text, /via callback host\.js:2 likely any/);
  assert.doesNotMatch(text, /context limited|truncated/);
  assert.equal(text.split("x".repeat(1750)).length - 1, 12);
  assert.doesNotMatch(text, /callback function|^source /m);
});
