import assert from "node:assert/strict";
import * as fs from "node:fs";
import { execFileSync } from "node:child_process";
import { it } from "node:test";
import { extractFacts } from "../../../code-index/lang/index.ts";
import { runCardTool as deliverCard } from "../../dispatch.ts";
import { collectDelivery as runCardTool } from "../../context-delivery-fixture.ts";
import { sourceRanges } from "../../source-assertion-fixture.ts";
import type { GraphData } from "../../types.ts";
import { project, withFiles } from "./fixture.ts";

function withSources<T>(
  sources: Record<string, string>,
  run: (graph: GraphData) => T,
): T {
  return withFiles(sources, (root, absolute) => {
    const files = Object.fromEntries(
      Object.entries(sources).map(([file, code]) => [
        file,
        { absPath: absolute[file], facts: extractFacts(code, file).facts },
      ]),
    );

    return run(project(files, root));
  });
}

for (const extension of ["js", "ts"]) {
  it(`shows the renamed dependency and its selected declarations in ${extension}`, () => {
    const sources = {
      [`core.${extension}`]:
        "export function normalizeLimit(value) { return value ?? 2; }\n",
      [`public.${extension}`]: `export { normalizeLimit as selectLimit } from './core.${extension}';\n`,
      [`run.${extension}`]: [
        `import { selectLimit } from './public.${extension}';`,
        `import { unused } from './unused.${extension}';`,
        "export function runBatch(items, limit) {",
        "  return items.slice(0, selectLimit(limit));",
        "}",
      ].join("\n"),
      [`unused.${extension}`]: "export const unused = 'unrelated';\n",
    };

    return withSources(sources, async (graph) => {
      const file = `run.${extension}`;
      const targetFile = `core.${extension}`;

      const target = graph.factsMap[targetFile].facts.find(
        (fact) => fact.role === "decl" && fact.name === "normalizeLimit",
      );

      assert.ok(target);

      for (const fact of graph.factsMap[file].facts) {
        if (fact.role === "call" && fact.name === "selectLimit")
          fact.origin = { file: targetFile, symbol: target.symbol };
      }

      const outgoing = await runCardTool(
        graph,
        "context",
        { queries: [{ file, symbol: "runBatch", direction: "outgoing" }] },
      );

      assert.deepEqual(sourceRanges(outgoing, file), [
        `source ${file}:1-1`,
        `source ${file}:3-5`,
      ]);

      assert.ok(outgoing.includes(`→ normalizeLimit ${targetFile}:1`));
      assert.match(outgoing, /^ +4:\d+ call selectLimit · args limit/m);

      assert.deepEqual(sourceRanges(outgoing, `public.${extension}`), [
        `source public.${extension}:1-1`,
      ]);

      assert.doesNotMatch(outgoing, /unrelated|import \{ unused \}/);

      const incoming = await runCardTool(
        graph,
        "context",
        {
          queries: [
            {
              file: targetFile,
              symbol: "normalizeLimit",
              direction: "incoming",
            },
          ],
        },
      );

      assert.match(incoming, /call selectLimit/);

      assert.deepEqual(sourceRanges(incoming, `public.${extension}`), [
        `source public.${extension}:1-1`,
      ]);

      assert.deepEqual(sourceRanges(incoming, targetFile), []);

      assert.deepEqual(sourceRanges(incoming, file), [
        `source ${file}:1-1`,
        `source ${file}:3-5`,
      ]);
    });
  });
}

it("keeps dynamic registry access unresolved and opens the registry itself", () => {
  const sources = {
    "dispatch.ts": "export function dispatch(items) { return items; }\n",
    "registry.ts": [
      "import { dispatch } from './dispatch';",
      "const forward = dispatch;",
      "export const commands = {",
      "  send: forward,",
      "};",
    ].join("\n"),
    "main.ts": [
      "import { commands } from './registry';",
      "export function execute(name, items) {",
      "  return commands[name](items);",
      "}",
    ].join("\n"),
  };

  return withSources(sources, async (graph) => {
    const text = await runCardTool(
      graph,
      "context",
      {
        queries: [
          { file: "main.ts", symbol: "execute", direction: "outgoing" },
        ],
      },
    );

    assert.deepEqual(sourceRanges(text, "main.ts"), ["source main.ts:1-4"]);
    assert.doesNotMatch(text, /call .* → dispatch\.ts\//);

    const registry = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "registry.ts", symbol: "commands" }] },
    );

    assert.deepEqual(sourceRanges(registry, "registry.ts"), [
      "source registry.ts:1-5",
    ]);

    assert.match(registry, /4   send: forward,/);
    assert.doesNotMatch(registry, /^\[SOURCE\] dispatch\.ts/m);
  });
});

it("delivers a selected registry larger than one response exactly once", () => {
  const payload = "registry-payload-".repeat(1400);

  const sources = {
    "registry.js": `export const registry = { payload: '${payload}' };\n`,
    "main.js":
      "import { registry } from './registry.js';\nfunction run() {\n  return registry.payload;\n}\n",
  };

  return withSources(sources, async (graph) => {
    const args = { queries: [{ file: "registry.js", symbol: "registry" }] };

    const initial = await deliverCard(
      graph,
      "context",
      args,
    );

    assert.ok(initial.length <= 16_000, String(initial.length));
    assert.match(initial, /more: "page:3\./);

    const complete = await runCardTool(
      graph,
      "context",
      args,
    );

    assert.deepEqual(sourceRanges(complete, "registry.js"), [
      "source registry.js:1-1",
    ]);

    assert.equal(complete.split(payload).length - 1, 1);
    assert.ok(complete.includes(sources["registry.js"].trim()));

    assert.doesNotMatch(
      complete,
      /context limited|source-omitted|truncated|^page /m,
    );
  });
});

it("does not attach imports shadowed by parameters or local declarations", () => {
  const sources = {
    "a.js": "export function foo() { return 1; }\n",
    "b.js": [
      "import { foo } from './a.js';",
      "export function run(foo) {",
      "  return foo();",
      "}",
    ].join("\n"),
  };

  return withSources(sources, async (graph) => {
    const text = await runCardTool(
      graph,
      "context",
      { queries: [{ file: "b.js", symbol: "run", direction: "outgoing" }] },
    );

    assert.deepEqual(sourceRanges(text, "b.js"), ["source b.js:2-4"]);

    assert.doesNotMatch(
      sourceRanges(text, "b.js").join("\n"),
      /^source b\.js:1-1$/m,
    );

    assert.doesNotMatch(text, /import \{ foo \}/);
  });
});

it("terminates reexport cycles and delivers each batch element independently", () => {
  const sources = {
    "a.js": "export { foo } from './b.js';\n",
    "b.js": "export { foo } from './a.js';\n",
    "run.js":
      "import { foo } from './a.js';\nfunction run() {\n  return foo();\n}\n",
  };

  return withSources(sources, async (graph) => {
    const query = { file: "run.js", symbol: "run" };

    const text = await runCardTool(
      graph,
      "context",
      { queries: [query, query] },
    );

    const blocks = text
      .split(/^\[\d+\]\n/gm)
      .slice(1)
      .map((block) => block.trim());

    assert.equal(blocks.length, 2);
    assert.equal(blocks[0], blocks[1]);

    for (const block of blocks) {
      assert.deepEqual(sourceRanges(block, "run.js"), ["source run.js:1-4"]);

      assert.match(block, /call foo · (?:unresolved|binding)/);
      assert.deepEqual(sourceRanges(block, "a.js"), ["source a.js:1-1"]);
      assert.deepEqual(sourceRanges(block, "b.js"), ["source b.js:1-1"]);
      assert.equal((block.match(/return foo\(\);/g) ?? []).length, 1);
    }
  });
});

it("delivers each selected declaration within bounded batch responses", () => {
  const sources: Record<string, string> = {};

  for (let index = 0; index < 8; index++) {
    sources[`table${index}.js`] =
      `export const table = { value: '${"x".repeat(2700)}' };\n`;
  }

  return withSources(sources, async (graph) => {
    const queries = Array.from({ length: 8 }, (_, index) => ({
      file: `table${index}.js`,
      symbol: "table",
    }));

    const initial = await deliverCard(
      graph,
      "context",
      { queries },
    );

    assert.ok(initial.length > 16_000, String(initial.length));

    assert.ok(
      initial.length <= queries.length * 11_000,
      String(initial.length),
    );

    assert.doesNotMatch(initial, /^delivery .*partial/m);

    const text = await runCardTool(
      graph,
      "context",
      { queries },
    );

    assert.equal(text, initial);
    assert.doesNotMatch(text, /source-omitted|context limited/);
    assert.match(text, /^\[8\]$/m);
    assert.match(text, /^context table table7\.js:1:\d+$/m);

    for (let index = 0; index < queries.length; index++) {
      const file = `table${index}.js`;

      assert.deepEqual(sourceRanges(text, file), [`source ${file}:1-1`]);

      assert.ok(text.includes(sources[file].trim()), file);

      const independent = await runCardTool(
        graph,
        "context",
        { queries: [queries[index]] },
      );

      const block = text
        .split(new RegExp(`^\\[${index + 1}\\]\\n`, "m"))[1]
        .split(/^\[\d+\]\n/m)[0]
        .trim();

      assert.equal(block, independent.trim());
    }
  });
});

it("does not repeat a reviewed registry as binding source outside its diff", () => {
  const sources = {
    "dispatch.js": "export function dispatch(items) { return items; }\n",
    "registry.js":
      "import { dispatch } from './dispatch.js';\nexport const commands = { send: dispatch };\n",
    "main.js":
      "import { commands } from './registry.js';\nfunction execute(name, items) {\n  const command = commands[name];\n  return command(items);\n}\n",
  };

  return withSources(sources, async (graph) => {
    const root = graph.meta.root;

    const target = graph.factsMap["registry.js"].facts.find(
      (fact) => fact.role === "decl" && fact.name === "commands",
    );

    assert.ok(target);

    graph.fileMap["registry.js"].exports.commands = {
      file: "registry.js",
      line: target.line,
    };

    for (const fact of graph.factsMap["main.js"].facts) {
      if (fact.role === "ref" && fact.name === "commands")
        fact.origin = { file: "registry.js", symbol: target.symbol };
    }

    execFileSync(
      "git",
      ["init"],
      { cwd: root, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["add", "."],
      { cwd: root, stdio: "ignore" },
    );

    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-m", "fixture"],
      { cwd: root, stdio: "ignore" },
    );

    fs.writeFileSync(
      `${root}/registry.js`,
      sources["registry.js"].replace("send:", "ship:"),
    );

    const text = await runCardTool(
      graph,
      "review",
      { queries: [{ files: ["registry.js"] }] },
    );

    assert.match(text, /^diff --git a\/registry\.js b\/registry\.js$/m);

    assert.deepEqual(sourceRanges(text, "main.js"), ["source main.js:1-5"]);

    assert.equal((text.match(/^\[SOURCE\] main\.js$/gm) ?? []).length, 1);
    assert.doesNotMatch(text, /^\[SOURCE\] registry\.js/m);
  });
});
