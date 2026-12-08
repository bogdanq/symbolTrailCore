import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { it } from "node:test";
import { collectDelivery } from "./context-delivery-fixture.ts";
import { runCardTool } from "./dispatch.ts";
import { decl, fact, project, withFiles } from "./facts-query/card/fixture.ts";
import { graphFromSources } from "./prepared-delivery/fixture.ts";
import type { QuerySource } from "./types.ts";

async function checkBudget(
  graph: QuerySource,
  tool: string,
  query: Record<string, unknown>,
) {
  const initial = await runCardTool(
    graph,
    tool,
    { queries: [query] },
  );

  assert.ok(initial.length > 8000, `${tool}: ${initial.length}`);
  assert.ok(initial.length <= 16_000, `${tool}: ${initial.length}`);
  assert.match(initial, /^delivery .*partial/m);

  const complete = await collectDelivery(
    graph,
    tool,
    { queries: [query] },
  );

  assert.ok(complete.length > 16_000, `${tool}: ${complete.length}`);

  assert.doesNotMatch(
    complete,
    /response-too-large|view-changed|invalid-input/,
  );

  for (const [count, maxChars] of [
    [2, 16_000],
    [3, 16_000],
    [4, 13_000],
    [5, 13_000],
    [6, 13_000],
    [7, 11_000],
    [8, 11_000],
  ] as const) {
    const batch = await runCardTool(
      graph,
      tool,
      { queries: Array.from({ length: count }, () => query) },
    );

    const blocks = batch.split(/^\[\d+\]\n/m).slice(1);

    assert.equal(blocks.length, count);

    assert.ok(
      batch.length <= count * maxChars,
      `${tool} × ${count}: ${batch.length}`,
    );

    assert.doesNotMatch(batch, /response-too-large|view-changed|invalid-input/);

    for (const block of blocks) {
      assert.match(block, /^delivery .*partial/m);

      assert.ok(
        block.length <= maxChars,
        `${tool} × ${count}: ${block.length}`,
      );

      assert.ok(
        block.length > maxChars - 2_000,
        `${tool} × ${count}: ${block.length}`,
      );
    }
  }
}

it("gives each card a response budget based on the batch size", () => {
  const source = [
    "function selected() {",
    "  leaf();",
    ...Array.from(
      { length: 64 },
      (_, index) => `  leaf('${"x".repeat(600)}${index}');`,
    ),
    "  return 'BODY_END_A';",
    "}",
    "function leaf() {}",
  ].join("\n");

  const files = {
    "a.js": source,
    "dead.js": Array.from(
      { length: 64 },
      (_, index) => `const candidate${index}${"x".repeat(600)} = 1;`,
    ).join("\n"),
    "find.js": Array.from(
      { length: 64 },
      (_, index) => `const match${index}${"x".repeat(600)} = 1;`,
    ).join(" "),
  };

  return withFiles(files, async (root, absolute) => {
    const graph = graphFromSources(root, files);

    for (const [tool, query] of [
      ["context", { file: "a.js", symbol: "selected" }],
      ["find", { file: "find.js", line: 1 }],
      ["dead", { src: "dead.js", more: "all" }],
    ] as const) {
      await checkBudget(
        graph,
        tool,
        query,
      );
    }

    for (const args of [
      ["init"],
      ["add", "."],
      ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "fixture"],
    ]) {
      execFileSync(
        "git",
        args,
        { cwd: root, stdio: "ignore" },
      );
    }

    writeFileSync(absolute["a.js"], source.replace(/x/g, "y"));

    await checkBudget(
      graph,
      "review",
      { files: ["a.js"] },
    );
  });
});

it("delivers the selected body before a large test consumer and keeps callee addresses inline", () => {
  const files = {
    "a.test.js": [
      "function testConsumer() {",
      "  selected();",
      ...Array.from({ length: 32 }, () => `  void '${"x".repeat(600)}';`),
      "  return 'CONSUMER_BODY_END';",
      "}",
    ].join("\n"),
    "m.js": [
      "function local() { return 'LOCAL_BODY'; }",
      "function selected() {",
      "  local();",
      "  remote();",
      "  return 'SELECTED_BODY';",
      "}",
    ].join("\n"),
    "z.js": "function remote() { return 'REMOTE_BODY'; }",
    "z.test.js":
      "function selectedTest() { selected(); return 'SELECTED_TEST'; }",
  };

  return withFiles(files, async (root) => {
    const graph = graphFromSources(root, files);
    const queries = [{ file: "m.js", symbol: "selected", direction: "both" }];

    const first = await runCardTool(
      graph,
      "context",
      { queries },
    );

    assert.match(first, /^delivery .*partial/m);

    assert.match(
      first,
      /^outgoing 2\n[\s\S]*call local · → local m\.js:1:[\s\S]*call remote · → remote z\.js:1:/m,
    );

    assert.match(
      first,
      /\[SOURCE\] m\.js[\s\S]*SELECTED_BODY[\s\S]*\[SOURCE\] a\.test\.js/,
    );

    assert.doesNotMatch(first, /CONSUMER_BODY_END/);

    const full = await collectDelivery(
      graph,
      "context",
      { queries },
    );

    assert.match(full, /SELECTED_BODY[\s\S]*CONSUMER_BODY_END/);
    assert.doesNotMatch(full, /LOCAL_BODY|REMOTE_BODY/);
    assert.equal((full.match(/^\[SOURCE\] m\.js$/gm) ?? []).length, 1);
    assert.equal((full.match(/SELECTED_BODY/g) ?? []).length, 1);

    for (const direction of ["outgoing", "both"] as const) {
      const selectedTest = await runCardTool(
        graph,
        "context",
        { queries: [{ file: "z.test.js", symbol: "selectedTest", direction }] },
      );

      assert.match(selectedTest, /call selected · → selected m\.js:2:/);
      assert.match(selectedTest, /SELECTED_TEST/);
      assert.doesNotMatch(selectedTest, /SELECTED_BODY/);
    }
  });
});

it("delivers production callers and reads before a large test consumer", () => {
  const files = {
    "a.test.js": [
      "function testConsumer() {",
      "  selected();",
      ...Array.from({ length: 32 }, () => `  void '${"x".repeat(600)}';`),
      "  return 'TEST_BODY_END';",
      "}",
    ].join("\n"),
    "b.js": "function reader() { return [selected, 'READ_BODY']; }",
    "m.js": [
      "function consumer() {",
      "  const saved = selected;",
      "  selected();",
      "  return [saved, 'CALL_BODY'];",
      "}",
    ].join("\n"),
    "target.js": "function selected() { return 1; }",
  };

  return withFiles(files, async (root) => {
    const graph = graphFromSources(root, files);

    const queries = [
      { file: "target.js", symbol: "selected", direction: "incoming" },
    ];

    graph.fileMap["a.test.js"]!.tag = "test";

    for (const file of ["b.js", "m.js"]) {
      const read = graph.factsMap[file]!.facts.find(
        (site) => site.role === "ref" && site.name === "selected",
      );

      assert.ok(read);

      read.origin = {
        file: "target.js",
        symbol: "target.js///selected/function",
      };
    }

    const first = await runCardTool(
      graph,
      "context",
      { queries },
    );

    assert.match(first, /^delivery .*partial/m);
    assert.match(first, /^incoming 4 files=3$/m);
    assert.match(first, /testCall=1\b/);

    const sourceHeadings = first.match(/^\[SOURCE\] .*$/gm);

    assert.deepEqual(sourceHeadings, [
      "[SOURCE] m.js",
      "[SOURCE] b.js",
      "[SOURCE] a.test.js",
    ]);

    const fromFind = await runCardTool(
      graph,
      "find",
      { queries: [{ file: "target.js", line: 1 }] },
    );

    assert.match(fromFind, /^points=1 files=1$/m);
    assert.doesNotMatch(fromFind, /^\[SOURCE\]/m);

    const complete = await collectDelivery(
      graph,
      "context",
      { queries },
    );

    assert.match(complete, /CALL_BODY[\s\S]*READ_BODY[\s\S]*TEST_BODY_END/);
    assert.equal((complete.match(/CALL_BODY/g) ?? []).length, 1);
    assert.equal((complete.match(/TEST_BODY_END/g) ?? []).length, 1);
  });
});

it("gives map and cycles the same doubled response budget", async () => {
  const files = Array.from(
    { length: 200 },
    (_, index) => `area/${"long-path-".repeat(10)}${index}.js`,
  );

  const graph = project({
    ...Object.fromEntries(
      files.map((file, index) => {
        const next = files[(index + 1) % files.length];
        const name = `target${index}${"x".repeat(1200)}`;

        return [
          file,
          {
            facts: [
              decl(
                file,
                name,
                1,
              ),
            ],
            exports: [name],
            out: [{ to: next, kind: "import", specifiers: [] }],
          },
        ];
      }),
    ),
    "outside.js": files.map((file, index) => {
      const name = `target${index}${"x".repeat(1200)}`;

      const target = decl(
        file,
        name,
        1,
      );

      return fact(
        "outside.js",
        "call",
        name,
        index + 1,
        { origin: { file, symbol: target.symbol } },
      );
    }),
  });

  await checkBudget(
    graph,
    "cycles",
    {},
  );

  await checkBudget(
    graph,
    "map",
    { prefix: "area" },
  );
});
