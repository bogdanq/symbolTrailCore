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

  const batch = await runCardTool(
    graph,
    tool,
    { queries: Array.from({ length: 8 }, () => query) },
  );

  assert.ok(batch.length > 8000, `${tool} batch: ${batch.length}`);
  assert.ok(batch.length <= 16_000, `${tool} batch: ${batch.length}`);
  assert.equal(batch.split(/^\[\d+\]\n/m).length - 1, 8);
  assert.doesNotMatch(batch, /response-too-large|view-changed|invalid-input/);
}

it("gives every source card a 16000-character response budget, shared by batch selections", () => {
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
      (_, index) => `const candidate${index} = '${"x".repeat(600)}';`,
    ).join("\n"),
  };

  return withFiles(files, async (root, absolute) => {
    const graph = graphFromSources(root, files);

    for (const [tool, query] of [
      ["callers", { file: "a.js", symbol: "leaf" }],
      ["callees", { file: "a.js", symbol: "selected" }],
      ["find", { file: "a.js", line: 69 }],
      ["shape", { name: "leaf", more: "all" }],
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
