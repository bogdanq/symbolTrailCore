/** Позиция экспортируемого binding сохраняется через алиасы и баррели. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { buildFileGraph } from "../../src/code-index/file-graph";
import { createJavascriptPack } from "../../src/code-index/lang";
import { buildFactsMap } from "../../src/code-index/fact-graph";
import { withFixture } from "../../src/test/pipeline";

for (const extension of ["js", "ts"]) {
  it(`distinguishes declarations on one line through renamed and star exports (${extension})`, () => {
    const code = "/* 😀 */ export function foo() {} export function bar() {}\n";
    const leaf = `a.${extension}`;

    withFixture(
      {
        [leaf]: code,
        [`one.${extension}`]: `export { bar as renamed } from "./${leaf}";\n`,
        [`two.${extension}`]: `export { renamed as again } from "./one.${extension}";\n`,
        [`star.${extension}`]: `export * from "./two.${extension}";\n`,
        [`use.${extension}`]: `import { again } from "./two.${extension}"; again();\n`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const foo = { file: leaf, line: 1, offset: code.indexOf("foo") };
        const bar = { file: leaf, line: 1, offset: code.indexOf("bar") };
        assert.deepEqual(fileMap[leaf]!.exports.foo, foo);
        assert.deepEqual(fileMap[leaf]!.exports.bar, bar);
        assert.deepEqual(fileMap[`one.${extension}`]!.exports.renamed, bar);
        assert.deepEqual(fileMap[`two.${extension}`]!.exports.again, bar);
        assert.deepEqual(fileMap[`star.${extension}`]!.exports.again, bar);

        const facts = buildFactsMap(fileMap, { deferTypes: true });

        const target = facts[leaf]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "bar",
        )!;

        const call = facts[`use.${extension}`]!.facts.find(
          (fact) => fact.role === "call",
        )!;

        assert.deepEqual(call.origin, { file: leaf, symbol: target.symbol });

        assert.deepEqual(call.originResolution, {
          source: "import",
          target: "declaration",
        });
      },
    );
  });
}
