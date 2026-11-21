import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`keeps an import declaration on its provider binding before initializer value flow (${extension})`, () => {
    const providerFile = `provider.${extension}`;
    const consumerFile = `consumer.${extension}`;

    withFixture(
      {
        "globals.d.ts": "declare const ambientSetting: boolean;",
        [providerFile]: "export const setting = ambientSetting;",
        [consumerFile]: `import { setting as localSetting } from "./provider";
export function read() { return localSetting; }`,
        "tsconfig.json": JSON.stringify({
          compilerOptions: { allowJs: true, noLib: true, types: [] },
        }),
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        const provider = facts[providerFile]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "setting",
        );

        const imported = facts[consumerFile]!.facts.find(
          (fact) => fact.role === "decl" && fact.importBinding,
        );

        assert.ok(provider?.symbol);
        assert.ok(imported);

        assert.deepEqual(imported.origin, {
          file: providerFile,
          symbol: provider.symbol,
        });

        assert.equal(imported.originResolution?.target, "binding");
        assert.equal(imported.lib, undefined);
      },
    );
  });
}

for (const extension of ["js", "ts"]) {
  it(`retains the exported variable for different conditional function implementations (${extension})`, () => {
    const providerFile = `provider.${extension}`;
    const consumerFile = `consumer.${extension}`;

    withFixture(
      {
        [providerFile]: `export const logEvent = enabled
  ? function logEvent() { return 1; }
  : function logEvent() { return 2; };`,
        [consumerFile]: 'import { logEvent } from "./provider";\nlogEvent();',
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        const provider = facts[providerFile]!.facts.find(
          (fact) =>
            fact.role === "decl" &&
            fact.declKind === "variable" &&
            fact.name === "logEvent",
        );

        const call = facts[consumerFile]!.facts.find(
          (fact) => fact.role === "call" && fact.name === "logEvent",
        );

        assert.ok(provider?.symbol);
        assert.ok(call);

        assert.deepEqual(call.origin, {
          file: providerFile,
          symbol: provider.symbol,
        });

        assert.equal(call.originResolution?.target, "binding");
      },
    );
  });
}

it("keeps missing value and type import declarations unresolved without losing local bindings", () => {
  withFixture(
    {
      "consumer.ts": `import { missingValue } from "missing-values-package";
import type { MissingType } from "missing-types-package";
export function use(value: MissingType) { missingValue(); return value; }`,
      "tsconfig.json": JSON.stringify({
        compilerOptions: { noLib: true, types: [] },
      }),
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["consumer.ts"]!.facts;

      for (const name of ["missingValue", "MissingType"]) {
        const declaration = facts.find(
          (fact) => fact.role === "decl" && fact.name === name,
        );

        const usage = facts.find(
          (fact) => fact.role !== "decl" && fact.name === name,
        );

        assert.ok(declaration?.symbol);
        assert.ok(usage);
        assert.equal(declaration.origin, undefined);
        assert.equal(declaration.lib, undefined);

        assert.deepEqual(usage.binding, {
          file: "consumer.ts",
          symbol: declaration.symbol,
        });

        assert.notEqual(usage.origin?.symbol, declaration.symbol);
      }
    },
  );
});
