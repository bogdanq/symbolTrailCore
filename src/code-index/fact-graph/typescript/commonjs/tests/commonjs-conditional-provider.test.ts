import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/index.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../index.ts";

for (const [extension, mode] of [
  ["js", "require"],
  ["ts", "require"],
  ["js", "esm"],
  ["ts", "esm"],
] as const) {
  it(`retains exact static targets from conditional CommonJS assignments (${extension}, ${mode})`, () => {
    const fixtures: Record<string, string> = {};
    const providerExtension = mode === "esm" ? "cjs" : "js";

    fixtures["tsconfig.json"] = JSON.stringify({
      compilerOptions: {
        allowJs: true,
        noLib: true,
        types: [],
        module: "Preserve",
      },
    });

    for (const [name, provider, member, construct] of [
      [
        "inline",
        "if (enabled) module.exports = function target() {};",
        "",
        false,
      ],
      [
        "named",
        "function target() {}\nif (enabled) module.exports = target;",
        "",
        false,
      ],
      [
        "arrow",
        "const target = () => {};\nif (enabled) module.exports = target;",
        "",
        false,
      ],
      [
        "class",
        "class Target {}\nif (enabled) module.exports = Target;",
        "",
        true,
      ],
      [
        "member",
        "if (enabled) exports.run = function target() {};",
        ".run",
        false,
      ],
      [
        "member-named",
        "function target() {}\nif (enabled) exports.run = target;",
        ".run",
        false,
      ],
    ] as const) {
      fixtures[`${name}.${providerExtension}`] = provider;
      const binding = `imported_${name.replace(/-/g, "_")}`;

      const load =
        mode === "esm"
          ? `import ${binding} from "./${name}.${providerExtension}";`
          : extension === "ts"
            ? `import ${binding} = require("./${name}.${providerExtension}");`
            : `const ${binding} = require("./${name}.${providerExtension}");`;

      fixtures[`use-${name}.${extension}`] =
        `${load}\n${construct ? "new " : ""}${binding}${member}();`;
    }

    fixtures[`stable.${providerExtension}`] =
      "function target() {}\nmodule.exports = target;";

    fixtures[`use-stable.${extension}`] =
      mode === "esm"
        ? `import stableImported from "./stable.${providerExtension}";\nstableImported();`
        : extension === "ts"
          ? `import stableImported = require("./stable.${providerExtension}");\nstableImported();`
          : `const stableImported = require("./stable.${providerExtension}");\nstableImported();`;

    withFixture(fixtures, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap);

      for (const name of [
        "inline",
        "named",
        "arrow",
        "class",
        "member",
        "member-named",
      ]) {
        const file = `use-${name}.${extension}`;

        const call = facts[file]!.facts.find(
          (fact) => fact.role === "call" && fact.line === 2,
        );

        assert.ok(call, file);

        const providerFile = `${name}.${providerExtension}`;

        const declaration = facts[providerFile]!.facts.find(
          (fact) =>
            fact.role === "decl" &&
            (fact.declKind === "function" || fact.declKind === "class"),
        );

        assert.ok(declaration?.symbol, providerFile);

        assert.deepEqual(call.origin, {
          file: providerFile,
          symbol: declaration.symbol,
        });

        assert.equal(call.originResolution?.target, "declaration");
        assert.equal(call.lib, undefined);

        if (extension === "ts" && mode === "require") {
          assert.equal(call.binding, undefined);
        }

        else if (!name.startsWith("member")) {
          const binding = facts[file]!.facts.find(
            (fact) =>
              fact.role === "decl" &&
              fact.name === `imported_${name.replace(/-/g, "_")}`,
          );

          assert.ok(binding?.symbol, file);
          assert.deepEqual(call.binding, { file, symbol: binding.symbol });
        }
      }

      const stable = facts[`use-stable.${extension}`]!.facts.find(
        (fact) => fact.role === "call" && fact.line === 2,
      );

      assert.deepEqual(stable?.origin, {
        file: `stable.${providerExtension}`,
        symbol: `stable.${providerExtension}///target/function`,
      });
    });
  });
}
