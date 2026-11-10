import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

const FLAG_NAME = "eprh_enableExhaustiveEffectDependenciesCompilerLint";
const PROVIDER_FILE = "shared/ReactFeatureFlags.js";
const CONTRACT_FILE = "src/ReactFeatureFlags.d.ts";

const FLOW_PROVIDER = `export const ${FLAG_NAME}:
  | 'off'
  | 'all'
  | 'extra-only'
  | 'missing-only' = 'off';`;

const CONFIG = JSON.stringify({
  compilerOptions: {
    allowJs: true,
    noLib: true,
    types: [],
    baseUrl: ".",
    paths: { "shared/*": ["shared/*"] },
  },
});

for (const extension of ["js", "ts"]) {
  it(`keeps the exact declaration contract when a Flow provider has no indexed declaration (${extension})`, () => {
    const consumerFile = `src/consumer.${extension}`;

    withFixture(
      {
        [PROVIDER_FILE]: FLOW_PROVIDER,
        [CONTRACT_FILE]: `declare module 'shared/ReactFeatureFlags' {
  export const ${FLAG_NAME}:
    | 'off'
    | 'all'
    | 'extra-only'
    | 'missing-only';
}`,
        [consumerFile]: `import { ${FLAG_NAME} as compilerLint } from 'shared/ReactFeatureFlags';
export const enabled = compilerLint !== 'off';`,
        "tsconfig.json": CONFIG,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        assert.equal(fileMap[consumerFile]!.out[0]?.to, PROVIDER_FILE);

        assert.equal(
          facts[PROVIDER_FILE]!.facts.some(
            (fact) => fact.role === "decl" && fact.name === FLAG_NAME,
          ),
          false,
        );

        const declaration = facts[CONTRACT_FILE]?.facts.find(
          (fact) => fact.role === "decl" && fact.name === FLAG_NAME,
        );

        const imported = facts[consumerFile]!.facts.find(
          (fact) => fact.role === "decl" && fact.importBinding,
        );

        const reference = facts[consumerFile]!.facts.find(
          (fact) => fact.role === "ref" && fact.name === "compilerLint",
        );

        assert.ok(declaration?.symbol);
        assert.ok(imported?.symbol);
        assert.ok(reference);

        assert.deepEqual(reference.origin, {
          file: CONTRACT_FILE,
          symbol: declaration.symbol,
        });

        assert.deepEqual(reference.originResolution, {
          source: "typescript",
          target: "contract",
        });

        assert.deepEqual(reference.binding, {
          file: consumerFile,
          symbol: imported.symbol,
        });

        assert.deepEqual(imported.origin, reference.origin);
        assert.equal(imported.originResolution?.target, "contract");
        assert.equal(reference.lib, undefined);
      },
    );
  });

  it(`does not use an unrelated declaration with the same exported name (${extension})`, () => {
    const consumerFile = `src/consumer.${extension}`;

    withFixture(
      {
        [PROVIDER_FILE]: FLOW_PROVIDER,
        [CONTRACT_FILE]: `declare module 'unrelated/ReactFeatureFlags' {
  export const ${FLAG_NAME}: 'off' | 'all';
}`,
        [consumerFile]: `import { ${FLAG_NAME} as compilerLint } from 'shared/ReactFeatureFlags';
export const enabled = compilerLint !== 'off';`,
        "tsconfig.json": CONFIG,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        const imported = facts[consumerFile]!.facts.find(
          (fact) => fact.role === "decl" && fact.importBinding,
        );

        const reference = facts[consumerFile]!.facts.find(
          (fact) => fact.role === "ref" && fact.name === "compilerLint",
        );

        assert.ok(imported?.symbol);
        assert.ok(reference);
        assert.deepEqual(reference.origin, { file: PROVIDER_FILE });

        assert.deepEqual(reference.originResolution, {
          source: "import",
          target: "unresolved",
        });

        assert.deepEqual(reference.binding, {
          file: consumerFile,
          symbol: imported.symbol,
        });

        assert.equal(reference.lib, undefined);
        assert.equal(imported.origin, undefined);
      },
    );
  });

  it(`retains an exact runtime provider when an ambient contract is also available (${extension})`, () => {
    const consumerFile = `src/consumer.${extension}`;

    withFixture(
      {
        [PROVIDER_FILE]: `export const ${FLAG_NAME} = 'off';`,
        [CONTRACT_FILE]: `declare module 'shared/ReactFeatureFlags' {
  export const ${FLAG_NAME}: 'off' | 'all';
}`,
        [consumerFile]: `import { ${FLAG_NAME} as compilerLint } from 'shared/ReactFeatureFlags';
export const enabled = compilerLint !== 'off';`,
        "tsconfig.json": CONFIG,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        const provider = facts[PROVIDER_FILE]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === FLAG_NAME,
        );

        const reference = facts[consumerFile]!.facts.find(
          (fact) => fact.role === "ref" && fact.name === "compilerLint",
        );

        assert.ok(provider?.symbol);
        assert.ok(reference);

        assert.deepEqual(reference.origin, {
          file: PROVIDER_FILE,
          symbol: provider.symbol,
        });

        assert.deepEqual(reference.originResolution, {
          source: "import",
          target: "binding",
        });
      },
    );
  });

  it(`does not treat an ambient module member as its declaration file export (${extension})`, () => {
    const consumerFile = `src/consumer.${extension}`;

    withFixture(
      {
        [CONTRACT_FILE]: `declare module 'unrelated/ReactFeatureFlags' {
  export const ${FLAG_NAME}: boolean;
}`,
        [consumerFile]: `import { ${FLAG_NAME} as compilerLint } from './ReactFeatureFlags.d.ts';
export const enabled = compilerLint;`,
        "tsconfig.json": CONFIG,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[consumerFile]!.facts;

        const imported = facts.find(
          (fact) => fact.role === "decl" && fact.importBinding,
        );

        const reference = facts.find(
          (fact) => fact.role === "ref" && fact.name === "compilerLint",
        );

        assert.ok(imported?.symbol);
        assert.ok(reference);
        assert.equal(imported.origin, undefined);
        assert.deepEqual(reference.origin, { file: CONTRACT_FILE });

        assert.deepEqual(reference.originResolution, {
          source: "import",
          target: "unresolved",
        });

        assert.deepEqual(reference.binding, {
          file: consumerFile,
          symbol: imported.symbol,
        });

        assert.equal(reference.lib, undefined);
      },
    );
  });
}
