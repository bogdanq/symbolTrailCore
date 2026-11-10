import assert from "node:assert/strict";
import { it } from "node:test";
import { writeFileSync } from "node:fs";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import { runCardTool as deliverCardTool } from "../../../dispatch.ts";
import { collectDelivery as runCardTool } from "../../../context-delivery-fixture.ts";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import { fact, project, withFiles } from "../fixture.ts";
import { ageCardCache } from "../../model-cache.ts";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../../sqlite/store.ts";
import type { GraphData, QuerySource } from "../../../types.ts";
import { setCardLimits } from "../shared/limits.ts";

function nextPage(text: string) {
  const line = text
    .split("\n")
    .find((row) => row.trimStart().startsWith("page "));

  assert.ok(line, text);
  const call = parseMcpCall(line.trim().slice(5));
  assert.ok(!("error" in call));

  return call;
}

function addresses(text: string) {
  return [...text.matchAll(/^\s*(p\d+_\d+\.js)\s+1$/gm)].map(
    (match) => match[1],
  );
}

function formsFixture(forms: number, sites: number) {
  const files = Object.fromEntries(
    Array.from({ length: forms }, (_, form) =>
      Array.from({ length: sites }, (_, site) => {
        const file = `p${form}_${site}.js`;

        return [
          file,
          [
            fact(
              file,
              "call",
              "foo",
              1,
              { args: ["arg" + form] },
            ),
          ],
        ];
      }),
    ).flat(),
  );

  const graph = project(files);
  graph.meta.version = "shape-contract";

  return graph;
}

it("delivers many small shape forms within the transport budget without losing addresses", async () => {
  const graph = formsFixture(500, 1);

  let reply = await runCardTool(
    graph,
    "shape",
    { queries: [{ name: "foo" }] },
  );

  const seen = addresses(reply);
  let pages = 1;

  while (/^\s*page /m.test(reply)) {
    assert.ok(pages++ < 20);
    assert.ok(reply.length <= 64_000);
    const next = nextPage(reply);

    reply = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    seen.push(...addresses(reply));
  }

  assert.doesNotMatch(reply, /response-too-large|view-changed/);
  assert.equal(seen.length, 500);
  assert.equal(new Set(seen).size, 500);
});

it("continues all unfinished forms after each form's delivered prefix", async () => {
  const graph = formsFixture(2, 20);

  const first = await runCardTool(
    graph,
    "shape",
    { queries: [{ name: "foo" }] },
  );

  assert.equal(addresses(first).length, 32);
  assert.equal((first.match(/^\s*page /gm) ?? []).length, 1);
  const next = nextPage(first);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.equal(addresses(rest).length, 8);
  assert.equal(new Set([...addresses(first), ...addresses(rest)]).size, 40);
  assert.doesNotMatch(rest, /^\s*page /m);
});

it("counts equal shape file paths in different repositories separately", async () => {
  const graphs = ["A", "B"].map((repo) => {
    const base = project({
      "a.js": [
        fact(
          "a.js",
          "call",
          "foo",
          1,
        ),
      ],
    });

    return graphFromMaps(
      base.fileMap,
      base.factsMap,
      { root: "/" + repo },
      { repo },
    );
  });

  const graph = indexFromMaps(graphs, {
    root: "/fixture",
    version: "shape-contract",
  });

  for (const query of [{ name: "foo" }, { name: "foo", form: "foo()" }]) {
    const reply = await runCardTool(
      graph,
      "shape",
      { queries: [query] },
    );

    assert.match(reply, /^foo  2 calls · 2 files/);
  }
});

it("delivers full long shape snippets before continuing the remaining indexed places", async () => {
  const code = Array.from(
    { length: 20 },
    () => `foo("${"x".repeat(5000)}");`,
  ).join("\n");

  await withFiles({ "a.js": code }, async (root, abs) => {
    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: Array.from({ length: 20 }, (_, index) =>
            fact(
              "a.js",
              "call",
              "foo",
              index + 1,
            ),
          ),
        },
      },
      root,
    );

    graph.meta.version = "shape-contract";

    const args = { queries: [{ name: "foo" }] };

    const partial = await deliverCardTool(
      graph,
      "shape",
      args,
    );

    assert.ok(partial.length <= 16_000, String(partial.length));
    assert.match(partial, /^delivery .*partial/m);
    assert.doesNotMatch(partial, /context limited|truncated/);

    const first = await runCardTool(
      graph,
      "shape",
      args,
    );

    assert.match(first, /total 20.*shown 16.*remaining 4/);
    assert.equal((first.match(/x{5000}/g) ?? []).length, 16);

    const next = nextPage(first);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.match(rest, /start 16.*shown 4.*remaining 0.*complete/);
    assert.equal((rest.match(/x{5000}/g) ?? []).length, 4);
    assert.doesNotMatch(rest, /^\s*page |context limited|truncated/m);
  });
});

async function withSqlIndex(
  graph: GraphData,
  run: (sql: QuerySource) => Promise<void>,
) {
  const db = openIndex(":memory:");
  const repo = graph.repo ?? "app";

  try {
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
      { root: graph.meta.root, at: "shape-contract" },
    );

    const sqlGraph = graphFromMaps(
      readFileSkeleton(db, repo),
      {},
      graph.meta,
    );

    sqlGraph.repo = graph.repo;
    sqlGraph.sql = { db, repo };
    const index = indexFromMaps([sqlGraph], graph.meta);
    index.db = db;
    index.dbPath = ":memory:";
    await run(index);
  }

  finally {
    db.close();
  }
}

it("preserves zero/false and every shape selector across pages and rejects changed selections", async () => {
  const graph = formsFixture(1, 20);

  for (const row of Object.values(graph.factsMap)) {
    for (const fact of row.facts) {
      fact.args = [];
      fact.object = "api";
      fact.isNew = false;
    }
  }

  const query = {
    name: "foo",
    argsCount: 0,
    object: "api",
    isNew: false,
    form: "api.foo()",
    repo: "app",
  };

  graph.repo = "app";

  await withSqlIndex(graph, async (sql) => {
    const first = await runCardTool(
      graph,
      "shape",
      { queries: [query] },
    );

    assert.match(first, /total 20.*shown 16.*remaining 4/);

    assert.equal(
      await runCardTool(
        sql,
        "shape",
        { queries: [query] },
      ),
      first,
    );

    const next = nextPage(first);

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

    assert.match(rest, /start 16.*shown 4.*complete/);
    const raw: unknown = next.args.queries;
    assert.ok(Array.isArray(raw));
    const selectors = raw[0] as Record<string, unknown>;

    for (const [key, value] of Object.entries(query))
      assert.equal(selectors[key], value);

    for (const changed of [
      { name: "bar" },
      { argsCount: 1 },
      { object: "other" },
      { isNew: true },
      { form: "foo()" },
      { file: "p0_0.js" },
      { repo: "B" },
    ]) {
      assert.match(
        await runCardTool(
          graph,
          "shape",
          { queries: [{ ...selectors, ...changed }] },
        ),
        /^view-changed:/,
      );
    }

    const fileQuery = { ...query, file: "p0_0.js" };

    const selectedFile = await runCardTool(
      graph,
      "shape",
      { queries: [fileQuery] },
    );

    assert.match(selectedFile, /^foo  1 calls · 1 files/);

    assert.equal(
      await runCardTool(
        sql,
        "shape",
        { queries: [fileQuery] },
      ),
      selectedFile,
    );
  });
});

for (const extension of ["js", "ts"]) {
  it(
    "keeps shape calls on one line addressable with and without source in maps and SQLite (" +
      extension +
      ")",
    async () => {
      const file = "a." + extension;
      const code = "foo(); foo(); foo();\n";

      await withFiles({ [file]: code }, async (root, abs) => {
        for (const available of [true, false]) {
          const graph = project(
            {
              [file]: {
                absPath: available
                  ? abs[file]
                  : "/missing/shape-contract." + extension,
                facts: extractFacts(code, file).facts,
              },
            },
            root,
          );

          graph.meta.version = "shape-contract";
          setCardLimits(graph, { SHAPE_FORM_LINES: 1 });

          await withSqlIndex(graph, async (sql) => {
            setCardLimits(sql, { SHAPE_FORM_LINES: 1 });

            const first = await runCardTool(
              graph,
              "shape",
              { queries: [{ name: "foo" }] },
            );

            assert.equal(
              await runCardTool(
                sql,
                "shape",
                { queries: [{ name: "foo" }] },
              ),
              first,
            );

            const next = nextPage(first);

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

            const combined = first + "\n" + rest;

            if (available) {
              assert.deepEqual(
                [...combined.matchAll(/\b1:(\d+)/g)].map((match) =>
                  Number(match[1]),
                ),
                [1, 8, 15],
              );
            }

            else {
              assert.doesNotMatch(combined, /\b1:\d/);

              assert.deepEqual(
                [...combined.matchAll(/@(\d+)-(\d+)/g)].map((match) => [
                  Number(match[1]),
                  Number(match[2]),
                ]),
                [
                  [0, 5],
                  [7, 12],
                  [14, 19],
                ],
              );
            }

            assert.match(rest, /start 1.*shown 2.*complete/);
          });
        }
      });
    },
  );
}

it("keeps global shape cursors stable after cache expiry and a new backend", async () => {
  const graph = formsFixture(2, 20);

  const first = await runCardTool(
    graph,
    "shape",
    { queries: [{ name: "foo" }] },
  );

  const next = nextPage(first);
  ageCardCache(graph, 0);

  const rest = await runCardTool(
    graph,
    next.tool,
    next.args,
  );

  assert.equal(
    await runCardTool(
      formsFixture(2, 20),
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

  assert.equal(addresses(rest).length, 8);
  assert.equal(new Set([...addresses(first), ...addresses(rest)]).size, 40);
});

it("refreshes shape source context without changing recorded forms or cached sites", async () => {
  const code = "foo(x);\n".repeat(20);

  await withFiles({ "a.js": code }, async (root, abs) => {
    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(code, "a.js").facts,
        },
      },
      root,
    );

    graph.meta.version = "shape-contract";

    const first = await runCardTool(
      graph,
      "shape",
      { queries: [{ name: "foo", form: "foo(x)" }] },
    );

    const next = nextPage(first);
    writeFileSync(abs["a.js"], code.split("foo(x)").join("foo(y)"));
    ageCardCache(graph, 0);

    const rest = await runCardTool(
      graph,
      next.tool,
      next.args,
    );

    assert.match(rest, /start 16.*shown 4.*complete/);
    assert.match(rest, /foo\(y\)/);
    assert.match(rest, /selection "foo\(x\)"/);
    assert.doesNotMatch(rest, /view-changed/);
  });
});

it("bounds the shape batch response and delivers every selection's complete context", async () => {
  const code = Array.from(
    { length: 16 },
    () => `foo("${"x".repeat(5000)}");`,
  ).join("\n");

  await withFiles({ "a.js": code }, async (root, abs) => {
    const graph = project(
      {
        "a.js": {
          absPath: abs["a.js"],
          facts: extractFacts(code, "a.js").facts,
        },
      },
      root,
    );

    const args = {
      queries: Array.from({ length: 8 }, () => ({ name: "foo" })),
    };

    const reply = await deliverCardTool(
      graph,
      "shape",
      args,
    );

    const blocks = reply.split(/^\[\d+\]\n/gm).slice(1);
    assert.equal(blocks.length, 8);
    assert.ok(reply.length <= 16_000);
    assert.ok((reply.match(/x/g) ?? []).length < 16_000);

    for (const block of blocks) {
      assert.match(block, /total 16.*shown 16.*remaining 0.*complete/);
      assert.match(block, /^delivery .*partial/m);
      assert.match(block, /^page shape/m);

      assert.doesNotMatch(
        block,
        /response-too-large|context limited|truncated/,
      );
    }

    const complete = await runCardTool(
      graph,
      "shape",
      args,
    );

    const completeBlocks = complete.split(/^\[\d+\]\n/gm).slice(1);

    assert.equal(completeBlocks.length, 8);

    for (const block of completeBlocks) {
      assert.equal((block.match(/x{5000}/g) ?? []).length, 16);

      assert.doesNotMatch(
        block,
        /delivery · |^\s*page |context limited|truncated/m,
      );
    }
  });
});

it("preserves empty shapes, exact boundaries, manual form/all and input errors", async () => {
  for (const count of [0, 1, 15, 16, 17]) {
    const graph = formsFixture(1, count);

    const first = await runCardTool(
      graph,
      "shape",
      { queries: [{ name: "foo" }] },
    );

    assert.match(
      first,
      new RegExp(
        `total ${count}.*shown ${Math.min(16, count)}.*remaining ${Math.max(0, count - 16)}`,
      ),
    );

    assert.equal(/^\s*page /m.test(first), count > 16);

    for (const more of ["all", "foo(arg0)"]) {
      const reply = await runCardTool(
        graph,
        "shape",
        { queries: [{ name: "foo", more }] },
      );

      assert.equal(addresses(reply).length, count);
    }

    const absent = await runCardTool(
      graph,
      "shape",
      { queries: [{ name: "foo", form: "foo(missing)" }] },
    );

    assert.match(absent, /^foo  0 calls · 0 files/);
    assert.doesNotMatch(absent, /^\s*page /m);
  }

  const graph = formsFixture(1, 1);

  assert.match(
    await runCardTool(
      graph,
      "shape",
      { queries: [{ name: "foo", file: "missing.js" }] },
    ),
    /Нет такого file/,
  );

  assert.match(
    await runCardTool(
      graph,
      "shape",
      { queries: [{ name: "foo", more: "page:invalid" }] },
    ),
    /^invalid-input:/,
  );

  assert.match(
    await runCardTool(
      graph,
      "shape",
      { queries: [{ name: "foo", argsCount: -1 }] },
    ),
    /^invalid-input:/,
  );
});
