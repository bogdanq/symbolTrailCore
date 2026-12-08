import { assertSelection } from "../../../selection-assertion-fixture.ts";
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
import { collectDelivery as runCardTool } from "../../../context-delivery-fixture.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import { ageCardCache } from "../../model-cache.ts";
import { decl, fact, project, withFiles } from "../fixture.ts";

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

it("keeps the 80-item catalog overview and delivers every remaining declaration once", async () => {
  for (const count of [0, 1, 79, 80, 81]) {
    const graph = fixture(count);
    const query = { src: "candidates.js" };

    await withSql([graph], async (sql) => {
      for (const source of [graph, sql]) {
        const first = await runCardTool(
          source,
          "dead",
          { queries: [query] },
        );

        assertSelection(first, {
          total: count + 1,
          shown: Math.min(count + 1, 80),
        });

        if (count + 1 <= 80) {
          assert.doesNotMatch(first, /^page /m);

          continue;
        }

        const next = transition(first);

        assert.equal(next.query.src, query.src);
        assert.equal(next.query.file, undefined);
        assert.equal(next.query.symbol, undefined);
        ageCardCache(source, 0);

        const rest = await runCardTool(
          source,
          next.tool,
          next.args,
        );

        assert.doesNotMatch(rest, /^selection\b/m);
        assert.doesNotMatch(rest, /^page /m);

        assert.equal(
          await runCardTool(
            source,
            next.tool,
            next.args,
          ),
          rest,
        );

        const names = [
          ...(first + "\n" + rest).matchAll(/\bcandidate\d+\b/g),
        ].map((match) => match[0]);

        assert.deepEqual(
          names,
          Array.from({ length: count }, (_, index) => `candidate${index}`),
        );
      }
    });
  }
});

it("preserves src and repo through pages and rejects changing their scope", async () => {
  const graphs = ["left", "right"].map((repo) => ({ ...fixture(81), repo }));

  const memory = indexFromMaps(graphs, { root: "/fixture" });
  const query = { src: "candidates.js", repo: "right" };

  await withSql(graphs, async (sql) => {
    for (const source of [memory, sql]) {
      const first = await runCardTool(
        source,
        "dead",
        { queries: [query] },
      );

      const next = transition(first);

      assert.equal(next.query.src, query.src);
      assert.equal(next.query.repo, query.repo);

      const rest = await runCardTool(
        source,
        next.tool,
        next.args,
      );

      assert.doesNotMatch(rest, /^selection\b/m);
      assert.doesNotMatch(rest, /^left$/m);

      for (const changed of [{ src: "a.js" }, { repo: "left" }]) {
        const text = await runCardTool(
          source,
          "dead",
          {
            queries: [{ ...next.query, ...changed }],
          },
        );

        assert.match(text, /^view-changed:.*\nrestart dead/);
      }
    }
  });
});

it("keeps manual file subsets inside the required src scope", async () => {
  const graph = fixture(3, "area/");

  graph.fileMap["outside.js"] = {
    ...graph.fileMap["area/candidates.js"]!,
    id: "outside.js",
  };

  graph.factsMap["outside.js"] = {
    facts: [
      decl(
        "outside.js",
        "outside",
        1,
      ),
    ],
  };

  await withSql([graph], async (sql) => {
    for (const source of [graph, sql]) {
      const subset = await runCardTool(
        source,
        "dead",
        {
          queries: [{ src: "area", more: "area/candidates.js" }],
        },
      );

      assert.doesNotMatch(subset, /^selection\b/m);
      assert.doesNotMatch(subset, /^selection\b/m);
      assert.doesNotMatch(subset, /outside|\btarget\b/);

      const outside = await runCardTool(
        source,
        "dead",
        {
          queries: [{ src: "area", more: "outside.js" }],
        },
      );

      assert.doesNotMatch(outside, /^selection\b/m);
      assert.doesNotMatch(outside, /decl outside/);
    }
  });
});

it("bounds independent dead batch replies and delivers every catalog item through its content tail", async () => {
  const graph = fixture(2000);
  const query = { src: "candidates.js", more: "all" };
  const args = { queries: Array.from({ length: 8 }, () => query) };

  const first = await deliverCardTool(
    graph,
    "dead",
    args,
  );

  assert.ok(first.length <= 8 * 11_000);
  assert.match(first, /^\[1\]\ndelivery .*partial/m);

  const complete = await runCardTool(
    graph,
    "dead",
    args,
  );

  const blocks = complete.split(/^\[\d+\]\n/gm).slice(1);

  assert.equal(blocks.length, 8);

  for (const block of blocks) {
    const names = [...block.matchAll(/\bcandidate\d+\b/g)].map(
      (match) => match[0],
    );

    assert.deepEqual(
      names,
      Array.from({ length: 2000 }, (_, index) => `candidate${index}`),
    );

    assert.doesNotMatch(block, /^selection\b/m);

    assert.doesNotMatch(
      block,
      /\btarget\b|delivery · |context limited|truncated/,
    );
  }
});

it("keeps test-only production candidates and excludes service declarations", async () => {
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
        { queries: [{ src: "." }] },
      );

      assert.match(catalog, /dead prod=4 test=1/);
      assert.match(catalog, /kinds file=1 export=0 import=0 decl=3/);
      assert.match(catalog, /target/);
      assert.match(catalog, /parameter/);
      assert.doesNotMatch(catalog, /anonymous|constructor|field|testCandidate/);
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
          const query = { queries: [{ src: file, more: "all" }] };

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

          assert.doesNotMatch(text, /^selection\b/m);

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
