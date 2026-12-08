/** Четыре категории собираются из готового индекса через публичный MCP-вход. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFileGraph } from "../../../../code-index/file-graph/index.ts";
import { buildFactsMap } from "../../../../code-index/fact-graph/index.ts";
import { createJavascriptPack } from "../../../../code-index/lang/index.ts";
import { openIndex, writeRepo } from "../../../../sqlite/store.ts";
import { graphFromMaps } from "../../../load.ts";
import { runCardTool } from "../../../dispatch.ts";
import { mapsOf, sqlIndex } from "../context/sql-fixture.ts";
import { withFiles } from "../fixture.ts";

async function query(
  sources: Record<string, string>,
  src = ".",
): Promise<string> {
  return withFiles(sources, async (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

    const graph = graphFromMaps(
      fileMap,
      buildFactsMap(fileMap),
      { root },
    );

    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        mapsOf(graph),
        { root, at: "dead-categories" },
      );

      const args = { queries: [{ src }] };

      const memory = await runCardTool(
        graph,
        "dead",
        args,
      );

      const stored = await runCardTool(
        sqlIndex(db, root),
        "dead",
        args,
      );

      assert.equal(stored, memory);

      return memory;
    }

    finally {
      db.close();
    }
  });
}

for (const extension of ["js", "ts"]) {
  it(`excludes object members and synthetic types while keeping unused bindings (${extension})`, async () => {
    const typedCopy =
      extension === "ts"
        ? "function copy(value: { inputField: number }): { outputField: number }"
        : "function copy(value)";

    const text = await query({
      [`entry.${extension}`]: [
        "const options = { optionKey: 1, nested: { nestedKey: true }, handler() { return 1; }, callback: () => 2 };",
        "console.log(options);",
        `${typedCopy} { return { outputField: value.inputField }; }`,
        "console.log(copy({ inputField: 1 }));",
        "const unusedBinding = { unusedObjectKey: 1 };",
        "function unusedFunction() { const unusedLocal = 1; return 0; }",
        "class Active { classField = 1; }",
        "console.log(new Active());",
      ].join("\n"),
    });

    assert.match(text, /unusedBinding no-usages/);
    assert.match(text, /unusedFunction no-usages/);
    assert.match(text, /unusedLocal no-usages/);
    assert.match(text, /classField no-usages/);

    assert.doesNotMatch(
      text,
      /(?:optionKey|nestedKey|nested|handler|callback|unusedObjectKey|inputField|outputField) no-usages/,
    );

    assert.doesNotMatch(text, /anonymous@/);
  });

  it(`separates all four categories and keeps local use independent from export use (${extension})`, async () => {
    const text = await query({
      [`entry.${extension}`]: `import './module.${extension}';\nimport { ignored } from './library.${extension}';`,
      [`module.${extension}`]: "export function localOnly() {}\nlocalOnly();",
      [`library.${extension}`]: "export function ignored() {}",
      [`orphan.${extension}`]: "",
    });

    assert.match(text, /kinds file=2 export=2 import=1 decl=1/);
    assert.match(text, /localOnly unused-export/);
    assert.doesNotMatch(text, /localOnly no-usages/);
    assert.match(text, /ignored unused-binding/);
    assert.match(text, /ignored unused-export/);
    assert.match(text, /ignored no-usages/);
    assert.match(text, /no-importers uncertain · possible entry point/);
  });

  it(`reuses resolved aliases and default reexports for confirmed consumers (${extension})`, async () => {
    const text = await query(
      {
        [`entry.${extension}`]: `import picked from './barrel.${extension}';\npicked();`,
        [`barrel.${extension}`]: `export { target as default } from './module.${extension}';`,
        [`module.${extension}`]:
          "export function target() {}\nexport function spare() {}",
      },
      `module.${extension}`,
    );

    assert.match(text, /kinds file=0 export=1 import=0 decl=1/);
    assert.match(text, /spare unused-export/);
    assert.doesNotMatch(text, /target (?:unused-export|no-usages)/);
  });

  it(`counts test imports separately and preserves conservative namespace usage (${extension})`, async () => {
    const text = await query({
      [`entry.${extension}`]: `import * as values from './module.${extension}';\nObject.values(values).forEach(value => value());`,
      [`module.${extension}`]: "export function used() {}",
      [`test-only.${extension}`]: "export function tested() {}",
      [`use.test.${extension}`]: `import { tested } from './test-only.${extension}';\ntested();`,
    });

    assert.doesNotMatch(text, /used (?:unused-export|no-usages)/);
    assert.match(text, /tested test-only/);
  });

  it(`keeps same-line imports from different declarations separate (${extension})`, async () => {
    const text = await query(
      {
        [`entry.${extension}`]: `import { work as kept } from './used.${extension}'; import { work as ignored } from './unused.${extension}';\nkept();`,
        [`used.${extension}`]: "export function work() {}",
        [`unused.${extension}`]: "export function work() {}",
      },
      `unused.${extension}`,
    );

    assert.match(text, /kinds file=0 export=1 import=0 decl=1/);
    assert.match(text, /work unused-export/);
    assert.match(text, /work no-usages/);
  });
}
