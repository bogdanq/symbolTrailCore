import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import type { FactsMap } from "../../model/types.ts";
import { libCards } from "../../libraries/cards.ts";

function withConfiguredFacts(
  files: Record<string, string>,
  options: Record<string, unknown>,
  verify: (facts: FactsMap) => void,
  configuration: { extends?: string } = {},
): void {
  withFixture(
    {
      "package.json": JSON.stringify({ name: "fixture" }),
      ...files,
      "tsconfig.json": JSON.stringify({
        ...configuration,
        compilerOptions: {
          allowJs: true,
          checkJs: false,
          noEmit: true,
          noLib: true,
          types: [],
          target: "ESNext",
          module: "ESNext",
          ...options,
        },
        include: ["**/*"],
      }),
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      verify(buildFactsMap(fileMap));
    },
  );
}

for (const extension of ["js", "ts"]) {
  it(`resolves default CommonJS imports and narrowed union contracts with omitted strict options (${extension})`, () => {
    const annotation =
      extension === "ts" ? 'picked: import("./types").Pick' : "picked";

    const jsDoc =
      extension === "js"
        ? '/** @param {import("./types").Pick} picked */\n'
        : "";

    withConfiguredFacts(
      {
        "provider.cjs": `class Analyzer {
  enter() { return 1; }
}
module.exports = Analyzer;`,
        "types.ts": `export type Pick =
  | { ok: true }
  | { ok: false; reason: string };`,
        [`entry.${extension}`]: `import Analyzer from "./provider.cjs";
const analyzer = new Analyzer();
analyzer.enter();
${jsDoc}export function read(${annotation}) {
  if (picked.ok) return;
  return picked.reason;
}`,
      },
      {},
      (facts) => {
        const entry = facts[`entry.${extension}`]!.facts;

        for (const name of ["Analyzer", "enter"]) {
          const target = facts["provider.cjs"]!.facts.find(
            (fact) => fact.role === "decl" && fact.name === name,
          );

          const call = entry.find(
            (fact) => fact.role === "call" && fact.name === name,
          );

          assert.ok(target?.symbol);

          assert.deepEqual(call?.origin, {
            file: "provider.cjs",
            symbol: target.symbol,
          });
        }

        const reason = facts["types.ts"]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "reason",
        );

        const reference = entry.find(
          (fact) => fact.role === "ref" && fact.name === "reason",
        );

        assert.ok(reason?.symbol);

        assert.deepEqual(reference?.origin, {
          file: "types.ts",
          symbol: reason.symbol,
        });

        assert.equal(reference?.originResolution?.target, "contract");
      },
    );
  });

  for (const [label, options, resolved] of [
    ["omitted", {}, true],
    ["strict", { strict: true }, true],
    ["non-strict", { strict: false }, extension === "js"],
    [
      "explicit noImplicitThis false",
      { noImplicitThis: false },
      extension === "js",
    ],
    [
      "strict with noImplicitThis false",
      { strict: true, noImplicitThis: false },
      extension === "js",
    ],
  ] as const) {
    it(`preserves checker this semantics for ${label} options (${extension})`, () => {
      withConfiguredFacts(
        {
          [`entry.${extension}`]: `export class Box {
  options = { nested: { value: 1 } };
  run() {
    const holder = {
      options: { nested: { value: 2 } },
      method() { return this.options.nested.value; },
    };
    return holder.method();
  }
}`,
        },
        options,
        (facts) => {
          const entry = facts[`entry.${extension}`]!.facts;

          const declaration = entry.find(
            (fact) =>
              fact.role === "decl" && fact.name === "value" && fact.line === 5,
          );

          const reference = entry.find(
            (fact) =>
              fact.role === "ref" &&
              fact.name === "value" &&
              fact.object === "this.options.nested",
          );

          assert.ok(reference);
          assert.ok(declaration?.symbol);

          assert.deepEqual(
            reference.origin,
            resolved
              ? { file: `entry.${extension}`, symbol: declaration.symbol }
              : undefined,
          );
        },
      );
    });
  }

  for (const disabled of [false, true]) {
    it(`honors ${disabled ? "disabled" : "default"} JSON module resolution (${extension})`, () => {
      const imported =
        extension === "js"
          ? 'const manifest = require("./manifest.json");'
          : 'import manifest from "./manifest.json";';

      withConfiguredFacts(
        {
          "manifest.json": '{"version":"1.2.3"}',
          [`entry.${extension}`]: `${imported}\nexport const version = manifest.version;`,
        },
        disabled ? { resolveJsonModule: false } : {},
        (facts) => {
          const reference = facts[`entry.${extension}`]!.facts.find(
            (fact) => fact.role === "ref" && fact.name === "version",
          );

          assert.ok(reference);

          assert.equal(reference.lib?.name, disabled ? undefined : "version");

          if (!disabled) assert.equal(reference.lib?.pkg, "fixture");
        },
      );
    });
  }

  for (const mode of ["omitted", "disabled", "inherited false"] as const) {
    it(`honors ${mode} JSON options with Node10 and external JSON providers (${extension})`, () => {
      const imports =
        extension === "js"
          ? `const manifest = require("external/manifest.json");
const metadata = require("external/package.json");`
          : `import manifest from "external/manifest.json";
import metadata from "external/package.json";`;

      const names = [
        "minimum_chrome_version",
        "browser_specific_settings",
        "gecko",
        "strict_min_version",
        "version",
      ];

      withConfiguredFacts(
        {
          "base.json": JSON.stringify({
            compilerOptions: { resolveJsonModule: false },
          }),
          "node_modules/external/package.json": JSON.stringify({
            name: "external",
            version: "1.2.3",
          }),
          "node_modules/external/manifest.json": JSON.stringify({
            minimum_chrome_version: "100",
            browser_specific_settings: { gecko: { strict_min_version: "100" } },
          }),
          [`entry.${extension}`]: `${imports}
manifest.minimum_chrome_version;
manifest.browser_specific_settings.gecko.strict_min_version;
metadata.version;`,
        },
        {
          moduleResolution: "node",
          ...(mode === "disabled" ? { resolveJsonModule: false } : {}),
        },
        (facts) => {
          const entry = facts[`entry.${extension}`]!.facts;

          for (const name of names) {
            const reference = entry.find(
              (fact) => fact.role === "ref" && fact.name === name,
            );

            assert.ok(reference, name);
            assert.equal(reference.origin, undefined);

            if (mode === "omitted") {
              assert.equal(reference.lib?.name, name);
              assert.equal(reference.lib?.pkg, "external");
              assert.equal(reference.likely, undefined);
            }

            else {
              assert.equal(reference.lib, undefined);
              assert.equal(reference.likely, "any");
            }
          }

          assert.deepEqual(
            libCards(facts)
              .filter(
                (card) => card.pkg === "external" && names.includes(card.name),
              )
              .map((card) => card.name)
              .sort(),
            mode === "omitted" ? [...names].sort() : [],
          );
        },
        mode === "inherited false" ? { extends: "./base.json" } : {},
      );
    });
  }

  for (const disabled of [false, true]) {
    it(`honors ${disabled ? "disabled" : "default"} synthetic namespace imports (${extension})`, () => {
      withConfiguredFacts(
        {
          "node_modules/external/package.json": JSON.stringify({
            name: "external",
            types: "index.d.ts",
          }),
          "node_modules/external/index.d.ts": "export function run(): number;",
          [`entry.${extension}`]:
            'import External from "external"; External.run();',
        },
        disabled ? { allowSyntheticDefaultImports: false } : {},
        (facts) => {
          const call = facts[`entry.${extension}`]!.facts.find(
            (fact) => fact.role === "call" && fact.name === "run",
          );

          assert.ok(call);
          assert.equal(call.lib?.name, disabled ? undefined : "run");

          if (!disabled) assert.equal(call.lib?.pkg, "external");
        },
      );
    });
  }
}
