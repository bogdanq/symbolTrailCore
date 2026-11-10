import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

const BARREL_COUNT = 14;

for (const extension of ["js", "ts"]) {
  for (const scenario of ["stable", "conditional"]) {
    it(`retains provider evidence through long ESM alias chains (${extension}, ${scenario})`, () => {
      const leaf = `leaf.${scenario === "conditional" ? "cjs" : extension}`;

      const fixtures: Record<string, string> = {
        "tsconfig.json": JSON.stringify({
          compilerOptions: {
            allowJs: true,
            noLib: true,
            types: [],
            module: "Preserve",
          },
        }),
        [leaf]:
          scenario === "conditional"
            ? "function target() {}\nif (enabled) module.exports = target;"
            : "export function target() { return 1; }",
      };

      for (let level = 0; level < BARREL_COUNT; level++) {
        const previous =
          level === 0 ? leaf : `barrel-${level - 1}.${extension}`;

        const imported =
          level === 0 && scenario === "conditional"
            ? "default as target"
            : "target";

        fixtures[`barrel-${level}.${extension}`] =
          `export { ${imported} } from "./${previous}";`;
      }

      const file = `use.${extension}`;

      fixtures[file] =
        `import { target } from "./barrel-${BARREL_COUNT - 1}.${extension}";
const forward = target;
target();
forward();`;

      withFixture(fixtures, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);
        const consumer = facts[file]!.facts;

        const calls = consumer.filter(
          (fact) =>
            fact.role === "call" &&
            (fact.name === "target" || fact.name === "forward"),
        );

        assert.equal(calls.length, 2);

        for (const call of calls) {
          assert.deepEqual(call.origin, {
            file: leaf,
            symbol: `${leaf}///target/function`,
          });

          const binding = consumer.find(
            (fact) => fact.role === "decl" && fact.name === call.name,
          );

          assert.ok(binding?.symbol);
          assert.deepEqual(call.binding, { file, symbol: binding.symbol });
          assert.equal(call.originResolution?.target, "declaration");
          assert.equal(call.lib, undefined);
        }
      });
    });
  }

  it(`follows long local initializer aliases and stops on cycles (${extension})`, () => {
    const declarations = Array.from(
      { length: BARREL_COUNT },
      (_, index) =>
        `const alias${index} = ${index ? `alias${index - 1}` : "target"};`,
    );

    const file = `entry.${extension}`;

    withFixture(
      {
        [file]: `function target() {}
${declarations.join("\n")}
alias${BARREL_COUNT - 1}();
const first = second;
const second = first;
first();
second();`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[file]!.facts;

        const call = facts.find(
          (fact) =>
            fact.role === "call" && fact.name === `alias${BARREL_COUNT - 1}`,
        );

        assert.deepEqual(call?.origin, {
          file,
          symbol: `${file}///target/function`,
        });

        for (const name of ["first", "second"]) {
          const cyclic = facts.find(
            (fact) => fact.role === "call" && fact.name === name,
          );

          assert.ok(cyclic);
          assert.notEqual(cyclic.originResolution?.target, "declaration");
        }
      },
    );
  });
}
