import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

const CONTRACT = `export declare const featureEnabled: boolean;
export declare const callable: (input: number) => number;
export declare function execute(input: number): number;
export interface FeatureContract {
  active: boolean;
  step(input: number): number;
}`;

for (const extension of ["js", "ts"]) {
  for (const contractExtension of ["d.ts", "d.mts", "d.cts"]) {
    const contractFile = `contracts.${contractExtension}`;

    it(`keeps direct declaration imports and their uses as contracts (${extension}, ${contractExtension})`, () => {
      const consumerFile = `consumer.${extension}`;

      const annotation =
        extension === "ts" ? "" : "/** @param {Contract} flags */";

      const parameter = extension === "ts" ? "flags: Contract" : "flags";

      withFixture(
        {
          [contractFile]: CONTRACT,
          [consumerFile]: `import {
  featureEnabled as enabled,
  callable as invoke,
  execute as executeAlias,
  FeatureContract as Contract,
} from './${contractFile}';
${annotation}
export function main(${parameter}) {
  invoke(1);
  executeAlias(2);
  return [enabled, flags.active, flags.step(3)];
}`,
          "tsconfig.json": JSON.stringify({
            compilerOptions: { allowJs: true, noLib: true, types: [] },
          }),
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const facts = buildFactsMap(fileMap);
          const declarations = facts[contractFile]!.facts;
          const uses = facts[consumerFile]!.facts;

          assert.equal(fileMap[consumerFile]!.out[0]?.to, contractFile);

          for (const [localName, declaredName, role] of [
            ["enabled", "featureEnabled", "ref"],
            ["invoke", "callable", "call"],
            ["executeAlias", "execute", "call"],
            ["Contract", "FeatureContract", "type"],
          ]) {
            const declaration = declarations.find(
              (fact) => fact.role === "decl" && fact.name === declaredName,
            );

            const imported = uses.find(
              (fact) =>
                fact.role === "decl" &&
                fact.name === localName &&
                fact.importBinding,
            );

            assert.ok(declaration?.symbol, declaredName);
            assert.ok(imported?.symbol, localName);

            const expected = {
              file: contractFile,
              symbol: declaration.symbol,
            };

            assert.deepEqual(imported.origin, expected);
            assert.equal(imported.originResolution?.target, "contract");

            if (localName === "Contract" && extension === "js") continue;

            const usage = uses.find(
              (fact) => fact.role === role && fact.name === localName,
            );

            assert.ok(usage, localName);
            assert.deepEqual(usage.origin, expected);
            assert.equal(usage.originResolution?.target, "contract");

            assert.deepEqual(usage.binding, {
              file: consumerFile,
              symbol: imported.symbol,
            });

            assert.equal(usage.lib, undefined);
          }

          for (const [name, role] of [
            ["active", "ref"],
            ["step", "call"],
          ]) {
            const declaration = declarations.find(
              (fact) =>
                fact.role === "decl" &&
                fact.name === name &&
                fact.inClass === "FeatureContract",
            );

            const usage = uses.find(
              (fact) => fact.role === role && fact.name === name,
            );

            assert.ok(declaration?.symbol, name);
            assert.ok(usage, name);

            assert.deepEqual(usage.origin, {
              file: contractFile,
              symbol: declaration.symbol,
            });

            assert.equal(usage.originResolution?.target, "contract");
            assert.equal(usage.lib, undefined);
          }
        },
      );
    });
  }
}

for (const extension of ["js", "ts"]) {
  it(`selects the exact overload of a direct declaration import (${extension})`, () => {
    const consumerFile = `consumer.${extension}`;
    const contractFile = "contracts.d.ts";

    withFixture(
      {
        [contractFile]: `export function execute(input: string): string;
export function execute(input: number): number;`,
        [consumerFile]: `import { execute as run } from './contracts.d.ts';
run(42);
run('input');`,
        "tsconfig.json": JSON.stringify({
          compilerOptions: { allowJs: true, noLib: true, types: [] },
        }),
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        const overloads = facts[contractFile]!.facts.filter(
          (fact) => fact.role === "decl" && fact.name === "execute",
        );

        const imported = facts[consumerFile]!.facts.find(
          (fact) => fact.role === "decl" && fact.importBinding,
        );

        const calls = facts[consumerFile]!.facts.filter(
          (fact) => fact.role === "call" && fact.name === "run",
        );

        assert.equal(overloads.length, 2);
        assert.equal(calls.length, 2);
        assert.ok(imported?.symbol);

        for (const [index, declarationLine] of [2, 1].entries()) {
          const call = calls[index]!;

          const selected = overloads.find(
            (fact) => fact.line === declarationLine,
          );

          assert.ok(selected?.symbol);

          assert.deepEqual(call.origin, {
            file: contractFile,
            symbol: selected.symbol,
          });

          assert.equal(call.originResolution?.target, "contract");

          assert.deepEqual(call.binding, {
            file: consumerFile,
            symbol: imported.symbol,
          });
        }
      },
    );
  });
}

it("keeps a local typeof reference in a declaration file as a contract", () => {
  withFixture(
    {
      "contracts.d.ts": `declare const flag: boolean;
export declare const copy: typeof flag;`,
      "tsconfig.json": JSON.stringify({
        compilerOptions: { noLib: true, types: [] },
      }),
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["contracts.d.ts"]!.facts;

      const declaration = facts.find(
        (fact) => fact.role === "decl" && fact.name === "flag",
      );

      const reference = facts.find(
        (fact) => fact.role === "type" && fact.name === "flag",
      );

      assert.ok(declaration?.symbol);
      assert.ok(reference);

      assert.deepEqual(reference.origin, {
        file: "contracts.d.ts",
        symbol: declaration.symbol,
      });

      assert.deepEqual(reference.originResolution, {
        source: "typescript",
        target: "contract",
      });
    },
  );
});
