/** Точные объявления полей сохраняются при TypeScript- и SCIP-разрешении. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves a semicolon-terminated class field across files (${extension})`, () => {
    const dep = `dep.${extension}`;
    const entry = `entry.${extension}`;

    withFixture(
      {
        [dep]: "export class Box { field = 1; }",
        [entry]: `import { Box } from "./${dep}"; export function read() { return new Box().field; }`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap);

        const field = facts[dep]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "field",
        );

        const reference = facts[entry]!.facts.find(
          (fact) => fact.role === "ref" && fact.name === "field",
        );

        assert.ok(field);

        assert.deepEqual(reference?.origin, {
          file: dep,
          symbol: field.symbol,
        });
      },
    );
  });

  it(`maps SCIP definitions to a returned property past its structural container (${extension})`, () => {
    const file = `entry.${extension}`;
    const definition = "  return { id: 12, other: 24 };";
    const reference = "export function use(value) { return value.id; }";
    const keyColumn = definition.indexOf("id");
    const readColumn = reference.indexOf(".id") + 1;

    withFixture(
      {
        [file]: `export function make() {\n${definition}\n}\n${reference}`,
        "index.scip.json": JSON.stringify({
          documents: [
            {
              relative_path: file,
              occurrences: [
                {
                  range: [1, keyColumn, keyColumn + 2],
                  symbol: "property-id",
                  symbol_roles: 1,
                },
                {
                  range: [3, readColumn, readColumn + 2],
                  symbol: "property-id",
                },
              ],
            },
          ],
        }),
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[file]!.facts;

        const field = facts.find(
          (fact) => fact.role === "decl" && fact.name === "id",
        );

        const read = facts.find(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "id" &&
            fact.referenceKind == null,
        );

        const key = facts.find(
          (fact) => fact.name === "id" && fact.referenceKind === "property-key",
        );

        assert.ok(field);
        assert.ok(key);
        assert.equal(key.origin, undefined);
        assert.equal(key.lib, undefined);
        assert.deepEqual(read?.origin, { file, symbol: field.symbol });
        assert.equal(read?.originResolution?.source, "scip");
      },
    );
  });
}
