import assert from "node:assert/strict";
import { it } from "node:test";
import * as fs from "node:fs";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../../sqlite/store.ts";
import { runCardTool as deliverCardTool } from "../../../dispatch.ts";
import {
  collectDelivery as runCardTool,
  deliveryPart,
} from "../../../context-delivery-fixture.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import { ageCardCache } from "../../model-cache.ts";
import { decl, fact, project, withFiles } from "../fixture.ts";
import { setCardLimits } from "../shared/limits.ts";

function transition(text: string) {
  const line = text.split("\n").find((row) => row.startsWith("page "));

  assert.ok(line, text);
  const call = parseMcpCall(line.slice(5));
  assert.ok(!("error" in call));
  const query = (call.args.queries as Record<string, unknown>[])[0]!;

  return { ...call, query };
}

function fixture(count: number, prefix = "") {
  const file = prefix + "a.js";

  const target = decl(
    file,
    "target",
    1,
  );

  const graph = project({
    [file]: [target],
    [prefix + "candidates.js"]: Array.from({ length: count }, (_, index) =>
      decl(
        prefix + "candidates.js",
        "candidate" + index,
        index + 1,
      ),
    ),
    [prefix + "uses.js"]: Array.from({ length: count }, (_, index) =>
      fact(
        prefix + "uses.js",
        "call",
        "target",
        index + 1,
        {
          origin: { file, symbol: target.symbol },
        },
      ),
    ),
  });

  graph.meta.version = "dead-contract";

  return graph;
}

async function withSql(
  graphs: GraphData[],
  run: (sql: QuerySource) => Promise<void>,
) {
  const db = openIndex(":memory:");

  try {
    const stored = graphs.map((graph) => {
      const repo = graph.repo ?? "app";

      writeRepo(
        db,
        repo,
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root: graph.meta.root, at: "dead-contract" },
      );

      const stored = graphFromMaps(
        readFileSkeleton(db, repo),
        {},
        graph.meta,
        {
          repo: graph.repo,
        },
      );

      stored.sql = { db, repo };

      return stored;
    });

    const sql = indexFromMaps(stored, graphs[0]!.meta);
    sql.db = db;
    sql.dbPath = ":memory:";
    await run(sql);
  }

  finally {
    db.close();
  }
}

it("keeps the independent 80-item overview in both dead modes and delivers every remaining item once", async () => {
  for (const count of [0, 1, 79, 80, 81]) {
    for (const symbol of [false, true]) {
      const graph = fixture(count);

      const query = symbol
        ? { file: "a.js", symbol: "target" }
        : { file: "candidates.js" };

      const first = await runCardTool(
        graph,
        "dead",
        { queries: [query] },
      );

      assert.match(
        first,
        new RegExp(
          `total ${count}.*shown ${Math.min(count, 80)}.*remaining ${Math.max(0, count - 80)}`,
        ),
      );

      if (count <= 80) {
        assert.doesNotMatch(first, /^page /m);

        continue;
      }

      const next = transition(first);
      assert.equal(next.query.file, query.file);
      assert.equal(next.query.symbol, query.symbol);
      ageCardCache(graph, 0);

      const rest = await runCardTool(
        graph,
        next.tool,
        next.args,
      );

      assert.match(rest, /start 80.*shown 1.*remaining 0.*complete/);
      assert.doesNotMatch(rest, /^page /m);

      assert.equal(
        await runCardTool(
          fixture(count),
          next.tool,
          next.args,
        ),
        rest,
      );

      assert.equal(
        await runCardTool(
          graph,
          next.tool,
          next.args,
        ),
        rest,
      );

      if (symbol) {
        assert.match(rest, /uses.js:81 call target/);
        assert.doesNotMatch(rest, /uses.js:(?:[1-9]|[1-7]\d|80)\s/);
      }

      else {
        const names = [
          ...(first + "\n" + rest).matchAll(/\b(candidate\d+)\b/g),
        ].map((match) => match[1]);

        assert.equal(names.length, count);
        assert.equal(new Set(names).size, count);
      }

      const full = await runCardTool(
        graph,
        "dead",
        { queries: [{ ...query, more: "all" }] },
      );

      assert.match(full, /start 0.*shown 81.*remaining 0.*complete/);
    }
  }
});

it("keeps a catalog file resolved by suffix instead of dropping its canonical hits", async () => {
  const graph = fixture(3, "src/");
  setCardLimits(graph, { DEAD_LIST: 1 });

  const first = await runCardTool(
    graph,
    "dead",
    { queries: [{ file: "candidates.js" }] },
  );

  assert.match(first, /total 3.*shown 1.*remaining 2/);
  const next = transition(first);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(rest, /start 1.*shown 2.*remaining 0.*complete/);
  assert.match(rest, /candidate1/);
  assert.doesNotMatch(rest, /candidate0|target/);
});

it("counts all production and test roles before paging while test labels count only page calls", async () => {
  const target = decl(
    "a.js",
    "target",
    1,
  );

  const origin = { file: "a.js", symbol: target.symbol };

  const graph = project({
    "a.js": [target],
    "b.js": [
      fact(
        "b.js",
        "ref",
        "target",
        1,
        { origin },
      ),
      fact(
        "b.js",
        "type",
        "target",
        2,
        { origin },
      ),
    ],
    "c.test.js": {
      tag: "test",
      facts: [
        fact(
          "c.test.js",
          "ref",
          "target",
          1,
          { origin },
        ),
        fact(
          "c.test.js",
          "call",
          "target",
          2,
          { origin },
        ),
      ],
    },
  });

  setCardLimits(graph, { DEAD_LIST: 1 });
  const query = { file: "a.js", symbol: "target" };

  const first = await runCardTool(
    graph,
    "dead",
    { queries: [query] },
  );

  assert.match(first, /^target.*live/m);
  assert.match(first, /prod 2 · test 2/);
  assert.match(first, /total 4.*shown 1.*remaining 3/);
  const next = transition(first);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.match(rest, /prod 2 · test 2/);
  assert.match(rest, /^test  1 call$/m);
  assert.match(rest, /type/);
  assert.match(rest, /read/);

  const emptySubset = await runCardTool(
    graph,
    "dead",
    { queries: [{ ...query, more: "missing.js" }] },
  );

  assert.match(emptySubset, /^target.*live/m);
  assert.match(emptySubset, /total 0.*complete/);
});

it("keeps test-only production candidates distinct from symbol liveness and excludes service declarations", async () => {
  const target = decl(
    "a.js",
    "target",
    1,
  );

  const graph = project({
    "a.js": [
      target,
      decl(
        "a.js",
        "anonymous",
        2,
      ),
      decl(
        "a.js",
        "constructor",
        3,
        { declKind: "method" },
      ),
      decl(
        "a.js",
        "Contract",
        4,
        { declKind: "type" },
      ),
      decl(
        "a.js",
        "field",
        5,
        { declKind: "variable", parent: "a.js///Contract/type" },
      ),
      decl(
        "a.js",
        "parameter",
        6,
        { declKind: "parameter" },
      ),
    ],
    "b.test.js": {
      tag: "test",
      facts: [
        decl(
          "b.test.js",
          "testCandidate",
          1,
        ),
        fact(
          "b.test.js",
          "type",
          "target",
          2,
          { origin: { file: "a.js", symbol: target.symbol } },
        ),
      ],
    },
  });

  await withSql([graph], async (sql) => {
    for (const src of [graph, sql]) {
      const catalog = await runCardTool(
        src,
        "dead",
        { queries: [{}] },
      );

      assert.match(catalog, /dead prod 3 · test 1/);
      assert.match(catalog, /target/);
      assert.match(catalog, /parameter/);
      assert.doesNotMatch(catalog, /anonymous|constructor|field|testCandidate/);

      const symbol = await runCardTool(
        src,
        "dead",
        { queries: [{ file: "a.js", symbol: "target" }] },
      );

      assert.match(symbol, /^target.*live/m);
      assert.match(symbol, /prod 0 · test 1/);
      assert.doesNotMatch(symbol, /\d+ call/);

      for (const name of ["anonymous", "constructor", "field"]) {
        assert.equal(
          await runCardTool(
            src,
            "dead",
            { queries: [{ file: "a.js", symbol: name }] },
          ),
          "",
        );
      }
    }
  });
});

it("does not present a missing or incomplete symbol address as a dead declaration", async () => {
  const graph = fixture(1);

  for (const query of [
    { symbol: "target" },
    { file: "missing.js", symbol: "target" },
    { file: "a.js", symbol: "missing" },
  ]) {
    const reply = await runCardTool(
      graph,
      "dead",
      { queries: [query] },
    );

    assert.match(
      reply,
      /Укажи file и symbol|Файл не найден|Объявление не найдено/,
    );

    assert.doesNotMatch(reply, /\bdead\b|selection.*complete/);
  }
});

it("preserves repository and file scopes in both dead modes with SQLite parity and selector validation", async () => {
  const graphs = ["A", "B"].map((repo) => {
    const graph = fixture(5);
    graph.repo = repo;

    return graph;
  });

  const memory = indexFromMaps(graphs, graphs[0]!.meta);
  setCardLimits(memory, { DEAD_LIST: 2 });

  await withSql(graphs, async (sql) => {
    setCardLimits(sql, { DEAD_LIST: 2 });

    for (const query of [
      { file: "candidates.js", repo: "B" },
      { file: "a.js", symbol: "target", repo: "B" },
    ]) {
      const first = await runCardTool(
        memory,
        "dead",
        { queries: [query] },
      );

      assert.equal(
        await runCardTool(
          sql,
          "dead",
          { queries: [query] },
        ),
        first,
      );

      const next = transition(first);
      assert.equal(next.query.repo, "B");

      const rest = await runCardTool(
        memory,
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

      assert.match(rest, /start 2.*shown 3.*remaining 0.*complete/);
      assert.doesNotMatch(rest, /^A$/m);

      for (const patch of [
        { repo: "A" },
        { file: "uses.js" },
        { symbol: "other" },
      ]) {
        assert.match(
          await runCardTool(
            memory,
            "dead",
            { queries: [{ ...next.query, ...patch }] },
          ),
          /^view-changed:.*\nrestart dead/,
        );
      }

      assert.match(
        await runCardTool(
          memory,
          "dead",
          { queries: [{ ...query, more: "page:broken" }] },
        ),
        /^invalid-input:/,
      );

      const fields = String(next.query.more).split(".");

      for (const offset of [5, 6]) {
        const more = fields
          .map((field, index) => (index === 2 ? String(offset) : field))
          .join(".");

        const reply = await runCardTool(
          memory,
          "dead",
          { queries: [{ ...next.query, more }] },
        );

        assert.match(
          reply,
          offset === 5
            ? /start 5.*shown 0.*remaining 0.*complete/
            : /^invalid-input:/,
        );

        assert.doesNotMatch(reply, /^page /m);
      }
    }

    memory.meta = { ...memory.meta, version: "updated" };

    const old = await runCardTool(
      sql,
      "dead",
      { queries: [{ file: "candidates.js", repo: "B" }] },
    );

    const next = transition(old);

    assert.match(
      await runCardTool(
        memory,
        next.tool,
        next.args,
      ),
      /^view-changed:.*\nrestart dead/,
    );
  });
});

for (const extension of ["js", "ts"]) {
  it(
    "preserves each same-line symbol usage across dead pages (" +
      extension +
      ")",
    () => {
      const file = "a." + extension;
      const code = "function target() {}\ntarget(); target(); target();\n";

      return withFiles({ [file]: code }, async (root, abs) => {
        const facts = extractFacts(code, file).facts;
        const target = facts.find((row) => row.role === "decl")!;

        for (const row of facts) {
          if (row.role === "call") row.origin = { file, symbol: target.symbol };
        }

        const graph = project({ [file]: { facts, absPath: abs[file] } }, root);
        graph.meta.version = "dead-contract";
        setCardLimits(graph, { DEAD_LIST: 1 });

        await withSql([graph], async (sql) => {
          setCardLimits(sql, { DEAD_LIST: 1 });

          const first = await runCardTool(
            graph,
            "dead",
            { queries: [{ file, symbol: "target" }] },
          );

          const next = transition(first);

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

          assert.deepEqual(
            [...(first + "\n" + rest).matchAll(/\b2:(\d+)/g)]
              .map((match) => Number(match[1]))
              .sort((a, b) => a - b),
            [1, 11, 21],
          );

          fs.unlinkSync(abs[file]!);

          const absent = await runCardTool(
            graph,
            next.tool,
            next.args,
          );

          assert.match(absent, /start 1.*shown 2.*remaining 0/);
          assert.doesNotMatch(absent, /2:\d+/);

          const ranges = [...absent.matchAll(/@(\d+)-(\d+)/g)].map((match) => [
            Number(match[1]),
            Number(match[2]),
          ]);

          assert.deepEqual(
            ranges,
            facts
              .filter((row) => row.role === "call")
              .slice(1)
              .map((row) => [row.call_start, row.call_end]),
          );
        });
      });
    },
  );
}

it("delivers every long dead snippet before continuing the remaining indexed addresses", () => {
  const code = Array.from(
    { length: 81 },
    (_, index) => `target('${index}${"x".repeat(3000)}');`,
  ).join("\n");

  return withFiles({ "uses.js": code }, async (root, abs) => {
    const graph = fixture(81);
    graph.meta.root = root;
    graph.fileMap["uses.js"]!.absPath = abs["uses.js"]!;

    const query = { queries: [{ file: "a.js", symbol: "target" }] };

    const partial = await deliverCardTool(
      graph,
      "dead",
      query,
    );

    assert.ok(partial.length <= 16_000, String(partial.length));
    assert.match(partial, /^delivery .*partial/m);
    assert.doesNotMatch(partial, /context limited|truncated/);

    const first = await runCardTool(
      graph,
      "dead",
      query,
    );

    assert.match(first, /total 81.*shown 80.*remaining 1/);
    assert.equal((first.match(/x{3000}/g) ?? []).length, 80);

    for (let index = 0; index < 80; index++)
      assert.equal(
        first.split(`target('${index}${"x".repeat(3000)}');`).length,
        2,
      );

    const next = transition(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.match(rest, /start 80.*shown 1.*remaining 0.*complete/);
    assert.doesNotMatch(rest, /^page /m);
    assert.match(rest, new RegExp(`target\\('80${"x".repeat(3000)}'\\);`));
  });
});

it("refreshes dead symbol snippets independently of the cached indexed model", () => {
  return withFiles({ "uses.js": "target('before');\n" }, async (root, abs) => {
    const graph = fixture(1);
    graph.meta.root = root;
    graph.fileMap["uses.js"]!.absPath = abs["uses.js"]!;
    const query = { queries: [{ file: "a.js", symbol: "target" }] };

    const first = await runCardTool(
      graph,
      "dead",
      query,
    );

    assert.match(first, /before/);
    fs.writeFileSync(abs["uses.js"]!, "target('after');\n");

    const after = await runCardTool(
      graph,
      "dead",
      query,
    );

    assert.match(after, /after/);
    assert.doesNotMatch(after, /before/);
  });
});

it("keeps file subsets through transport pages in both dead modes without expanding the catalog", async () => {
  const graph = fixture(2000);

  for (const query of [
    { file: "candidates.js", more: "candidates.js" },
    { file: "a.js", symbol: "target", more: "uses.js" },
  ]) {
    const batch = await deliverCardTool(
      graph,
      "dead",
      {
        queries: Array.from({ length: 8 }, () => query),
      },
    );

    assert.ok(batch.length <= 64_000);
    const first = batch.split(/^\[2\]\n/m)[0]!;
    assert.match(first, /^delivery .*partial/m);
    const next = transition(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.doesNotMatch(rest, /^page /m);

    const received = deliveryPart(first.replace(/^\[1\]\n/, "")) + rest;

    assert.match(received, /remaining 0.*complete/);

    if (query.symbol) {
      assert.match(received, /selection "uses.js"/);

      const locations = received.split("\n").flatMap((line) => {
        const list = line.match(
          /^\s+(?:uses\.js:)?(\d+(?: \d+)*)(?=\s|$)/,
        )?.[1];

        return list?.split(" ").map(Number) ?? [];
      });

      assert.deepEqual(
        locations,
        Array.from({ length: 2000 }, (_, index) => index + 1),
      );
    }

    else {
      assert.doesNotMatch(received, /\btarget\b/);

      const names = [...received.matchAll(/\bcandidate\d+\b/g)].map(
        (match) => match[0],
      );

      assert.deepEqual(
        names,
        Array.from({ length: 2000 }, (_, index) => `candidate${index}`),
      );
    }
  }
});

it("bounds the dead batch response and delivers each query's complete snippets through its tail", () => {
  const code = Array.from(
    { length: 81 },
    (_, index) => `target('${index}${"x".repeat(3000)}');`,
  ).join("\n");

  return withFiles({ "uses.js": code }, async (root, abs) => {
    const graph = fixture(81);
    graph.meta.root = root;
    graph.fileMap["uses.js"]!.absPath = abs["uses.js"]!;

    const query = { file: "a.js", symbol: "target" };
    const args = { queries: Array.from({ length: 8 }, () => query) };

    const reply = await deliverCardTool(
      graph,
      "dead",
      args,
    );

    assert.ok(reply.length <= 16_000);
    assert.ok((reply.match(/x/g)?.length ?? 0) < 16_000);
    assert.equal((reply.match(/shown 80.*remaining 1/g) ?? []).length, 8);
    assert.doesNotMatch(reply, /response-too-large|source-omitted/);

    const complete = await runCardTool(
      graph,
      "dead",
      args,
    );

    const blocks = complete.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(blocks.length, 8);

    for (const block of blocks) {
      assert.equal((block.match(/x{3000}/g) ?? []).length, 80);
      assert.match(block, /^page dead/m);
      assert.doesNotMatch(block, /context limited|truncated|delivery · /);
    }
  });
});

for (const extension of ["js", "ts"]) {
  it(
    "keeps same-named catalog declarations on one line distinct (" +
      extension +
      ")",
    () => {
      const file = "a." + extension;

      const code =
        "function one() { function foo() {} } function two() { function foo() {} }\n";

      return withFiles({ [file]: code }, async (root, abs) => {
        const graph = project(
          {
            [file]: {
              absPath: abs[file],
              facts: extractFacts(code, file).facts,
            },
          },
          root,
        );

        graph.meta.version = "dead-contract";

        await withSql([graph], async (sql) => {
          const query = { queries: [{ file, more: "all" }] };

          const text = await runCardTool(
            graph,
            "dead",
            query,
          );

          assert.equal(
            await runCardTool(
              sql,
              "dead",
              query,
            ),
            text,
          );

          assert.match(text, /total 4.*shown 4.*complete/);

          const addresses = [...text.matchAll(/\b1:(\d+)/g)].map((match) =>
            Number(match[1]),
          );

          assert.deepEqual(
            addresses.sort((a, b) => a - b),
            [
              code.indexOf("one") + 1,
              code.indexOf("foo") + 1,
              code.indexOf("two") + 1,
              code.lastIndexOf("foo") + 1,
            ],
          );

          fs.unlinkSync(abs[file]!);

          const absent = await runCardTool(
            graph,
            "dead",
            query,
          );

          assert.equal((absent.match(/\bfoo @\d+-\d+/g) ?? []).length, 2);
        });
      });
    },
  );
}
