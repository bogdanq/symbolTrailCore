/** Метаданные приложения не подтверждают идентичность вложенного внешнего пакета. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import { libCards, packageName } from "../cards.ts";

for (const extension of ["js", "ts"]) {
  for (const manifest of [
    '{"types":"index.d.ts"}',
    '{"name":"","types":"index.d.ts"}',
    '{"name":42,"types":"index.d.ts"}',
  ]) {
    it(`does not inherit an app identity across a package boundary (${extension}, ${manifest})`, () => {
      const type = 'import("missing").Remote';
      const union = `import("./local").Local | ${type}`;
      const directParameter = extension === "ts" ? `value: ${type}` : "value";
      const unionParameter = extension === "ts" ? `value: ${union}` : "value";

      const directDoc =
        extension === "js" ? `/** @param {${type}} value */\n` : "";

      const unionDoc =
        extension === "js" ? `/** @param {${union}} value */\n` : "";

      withFixture(
        {
          "package.json": '{"name":"consumer","version":"9.0.0"}',
          "tsconfig.json":
            '{"compilerOptions":{"strict":true,"allowJs":true,"checkJs":true}}',
          "node_modules/missing/package.json": manifest,
          "node_modules/missing/index.d.ts":
            "export interface Remote { shared: number }",
          "local.ts": "export interface Local { shared: number }",
          [`entry.${extension}`]: `${directDoc}export function direct(${directParameter}) { return value.shared; }
${unionDoc}export function mixed(${unionParameter}) { return value.shared; }`,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const facts = buildFactsMap(fileMap);

          const uses = facts[`entry.${extension}`]?.facts.filter(
            (fact) => fact.role === "ref" && fact.name === "shared",
          );

          assert.equal(uses?.length, 2);
          const [direct, mixed] = uses ?? [];
          assert.ok(direct);
          assert.ok(mixed);
          assert.equal(direct.origin, undefined);
          assert.equal(direct.lib, undefined);
          assert.equal(direct.targetCandidates, undefined);
          assert.equal(mixed.origin, undefined);
          assert.equal(mixed.lib, undefined);
          assert.equal(mixed.targetCandidates?.complete, false);
          assert.equal(mixed.targetCandidates?.targets.length, 1);
          assert.equal(mixed.targetCandidates?.targets[0]?.kind, "indexed");
          assert.deepEqual(libCards(facts), []);

          assert.equal(
            packageName(`${root}/node_modules/missing/index.d.ts`),
            undefined,
          );
        },
      );
    });
  }
}
