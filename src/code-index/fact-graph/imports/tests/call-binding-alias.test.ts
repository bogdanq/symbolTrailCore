import assert from "node:assert/strict";
import { it } from "node:test";
import { Checker } from "../../../ts-runtime/sync.ts";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`does not turn namespace or unknown ESM bindings into value origins (${extension})`, () => {
    withFixture(
      {
        [`provider.${extension}`]: "export function execute() { return 1; }",
        [`entry.${extension}`]: `import * as provider from "./provider";
import missing from "unknown-package";
provider;
missing();`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[`entry.${extension}`]!.facts;

        for (const name of ["provider", "missing"]) {
          const declaration = facts.find(
            (fact) => fact.role === "decl" && fact.name === name,
          );

          const reference = facts.find(
            (fact) => fact.role !== "decl" && fact.name === name,
          );

          assert.ok(declaration && reference);
          assert.equal(reference.binding?.symbol, declaration.symbol);
          assert.equal(reference.origin, undefined);
          assert.equal(reference.lib, undefined);
        }
      },
    );
  });

  it(`keeps a local import binding when the provider exports a variable (${extension})`, () => {
    withFixture(
      {
        [`provider.${extension}`]: "export const execute = createExecute();",
        [`entry.${extension}`]:
          'import { execute } from "./provider";\nexecute();',
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[`entry.${extension}`]!.facts;

        const declaration = facts.find(
          (fact) =>
            fact.role === "decl" &&
            fact.importBinding &&
            fact.name === "execute",
        );

        const call = facts.find(
          (fact) => fact.role === "call" && fact.name === "execute",
        );

        assert.ok(declaration && call);

        assert.deepEqual(call.binding, {
          file: `entry.${extension}`,
          symbol: declaration.symbol,
        });
      },
    );
  });

  it(`preserves a require-property call binding before following its value (${extension})`, () => {
    withFixture(
      {
        [`provider.${extension}`]: "export function execute() { return 1; }",
        [`entry.${extension}`]: `const execute = require("./provider").execute;
execute();
execute();`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);
        const entry = facts[`entry.${extension}`]!.facts;

        const binding = entry.find(
          (fact) => fact.role === "decl" && fact.name === "execute",
        );

        const calls = entry.filter(
          (fact) => fact.role === "call" && fact.name === "execute",
        );

        assert.ok(binding);
        assert.equal(calls.length, 2);

        for (const call of calls) {
          assert.deepEqual(call.binding, {
            file: `entry.${extension}`,
            symbol: binding.symbol,
          });

          assert.deepEqual(call.origin, {
            file: extension === "js" ? "provider.js" : "entry.ts",
            symbol:
              extension === "js"
                ? "provider.js///execute/function"
                : binding.symbol,
          });

          assert.equal(
            call.originResolution?.target,
            extension === "js" ? "declaration" : "binding",
          );
        }
      },
    );
  });

  it(`retains the exact local call target when a require provider is unknown (${extension})`, () => {
    withFixture(
      {
        [`entry.${extension}`]: `const execute = require("missing-provider").execute;
execute();`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[`entry.${extension}`]!.facts;

        const binding = facts.find(
          (fact) => fact.role === "decl" && fact.name === "execute",
        );

        const call = facts.find(
          (fact) => fact.role === "call" && fact.name === "execute",
        );

        assert.ok(binding && call);

        assert.deepEqual(call.binding, {
          file: `entry.${extension}`,
          symbol: binding.symbol,
        });

        assert.deepEqual(call.origin, call.binding);
        assert.equal(call.originResolution?.target, "binding");
      },
    );
  });
}

it("queries an already resolved import only for its missing binding", (test) => {
  withFixture(
    {
      "provider.ts": "export function execute() { return 1; }",
      "entry.ts":
        'import { execute } from "./provider";\nexecute();\nexecute();',
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const original = Checker.prototype.getAliasedSymbol;
      let aliases = 0;

      test.mock.method(
        Checker.prototype,
        "getAliasedSymbol",
        function (
          this: Checker,
          ...parameters: Parameters<Checker["getAliasedSymbol"]>
        ) {
          aliases += 1;

          return Reflect.apply(
            original,
            this,
            parameters,
          );
        },
      );

      const facts = buildFactsMap(fileMap);

      const provider = facts["provider.ts"]!.facts.find(
        (fact) => fact.role === "decl" && fact.name === "execute",
      );

      const calls = facts["entry.ts"]!.facts.filter(
        (fact) => fact.role === "call" && fact.name === "execute",
      );

      assert.ok(provider);
      assert.equal(calls.length, 2);

      for (const call of calls) {
        assert.deepEqual(call.origin, {
          file: "provider.ts",
          symbol: provider.symbol,
        });

        assert.ok(call.binding?.symbol);
      }

      assert.equal(aliases, 1);
    },
  );
});

for (const extension of ["js", "ts"]) {
  it(`keeps the receiver import binding on a property assignment (${extension})`, () => {
    withFixture(
      {
        [`provider.${extension}`]: "export const state = { value: 0 };",
        [`entry.${extension}`]:
          'import { state } from "./provider";\nstate.value = 1;',
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[`entry.${extension}`]!.facts;

        const declaration = facts.find(
          (fact) =>
            fact.role === "decl" && fact.importBinding && fact.name === "state",
        );

        const receiver = facts.find(
          (fact) => fact.role === "ref" && fact.name === "state",
        );

        assert.ok(declaration && receiver);

        assert.deepEqual(receiver.binding, {
          file: `entry.${extension}`,
          symbol: declaration.symbol,
        });

        assert.equal(receiver.origin?.file, `provider.${extension}`);
      },
    );
  });

  it(`keeps a library receiver on a property assignment (${extension})`, () => {
    withFixture(
      {
        "node_modules/environment/package.json":
          '{"name":"environment","types":"index.d.ts"}',
        "node_modules/environment/index.d.ts":
          "export const external: { value: number };",
        [`entry.${extension}`]:
          'import { external } from "environment";\nexternal.value = 1;',
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[`entry.${extension}`]!.facts;

        const declaration = facts.find(
          (fact) =>
            fact.role === "decl" &&
            fact.importBinding &&
            fact.name === "external",
        );

        const receiver = facts.find(
          (fact) => fact.role === "ref" && fact.name === "external",
        );

        assert.ok(declaration && receiver);

        assert.deepEqual(receiver.binding, {
          file: `entry.${extension}`,
          symbol: declaration.symbol,
        });

        assert.equal(receiver.lib?.pkg, "environment");
        assert.equal(receiver.lib?.name, "external");
      },
    );
  });
}
