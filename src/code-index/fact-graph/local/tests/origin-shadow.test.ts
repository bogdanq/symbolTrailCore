import { it } from "node:test";
import assert from "node:assert/strict";
import { buildFileGraph } from "../../../file-graph/index.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../index.ts";
import { withFixture } from "../../../../test/pipeline.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves imported names in their lexical scope at each call position (${extension})`, () => {
    const source = `import { leaf } from "./dep.${extension}";
export function outer() { return leaf(); }
export function inner() { return leaf(); function leaf() { return "inner"; } }
export function parameter(leaf${extension === "ts" ? ": () => string" : ""}) { return leaf(); }
export function variable() { const leaf = () => "variable"; return leaf(); }
export function blocks() { leaf(); { const leaf = () => "first"; leaf(); } { const leaf = () => "second"; leaf(); } leaf(); }
export function closure() { function leaf() { return "enclosing"; } return function nested() { return leaf(); }; }
export function hoisted() { { var leaf = () => "hoisted"; } return leaf(); }
export function expression() { return (function leaf() { return leaf(); })(); }
export function defaulted(leaf = () => "default") { return leaf(); }
export function destructured({ leaf }${extension === "ts" ? ": { leaf: () => string }" : ""}) { return leaf(); }
export function references() {
  const before = leaf;
  {
    const leaf = () => "reference";
    const local = leaf;
  }
  const after = leaf;
}`;

    withFixture(
      {
        [`dep.${extension}`]: "export function leaf() { return 'imported'; }",
        [`entry.${extension}`]: source,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);
        const facts = factsMap[`entry.${extension}`]!.facts;

        const imported = factsMap[`dep.${extension}`]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "leaf",
        )!;

        const declarations = facts.filter(
          (fact) => fact.role === "decl" && fact.name === "leaf",
        );

        const target = (snippet: string) => {
          const position = source.indexOf(snippet);

          assert(position >= 0, snippet);

          const declaration = declarations.find(
            (fact) => fact.span_start === position,
          );

          assert.ok(declaration, snippet);

          return declaration;
        };

        const calls = facts.filter(
          (fact) => fact.role === "call" && fact.name === "leaf",
        );

        const destructuredParameter = declarations.find(
          (fact) =>
            fact.declKind === "parameter" && fact.inFunction === "destructured",
        );

        assert.ok(destructuredParameter);

        const expected = [
          imported,
          target('function leaf() { return "inner"; }'),
          declarations.find((fact) => fact.declKind === "parameter")!,
          target('() => "variable"'),
          imported,
          target('() => "first"'),
          target('() => "second"'),
          imported,
          target('function leaf() { return "enclosing"; }'),
          target('() => "hoisted"'),
          target("function leaf() { return leaf(); }"),
          declarations.find(
            (fact) =>
              fact.declKind === "parameter" && fact.inFunction === "defaulted",
          )!,
          destructuredParameter,
        ];

        assert.equal(calls.length, expected.length);

        for (const [index, call] of calls.entries()) {
          const declaration = expected[index]!;

          assert.ok(declaration);

          assert.deepEqual(
            call.origin,
            {
              file:
                declaration === imported
                  ? `dep.${extension}`
                  : `entry.${extension}`,
              symbol: declaration.symbol,
            },
            `${call.inFunction} at ${call.name_start}`,
          );

          assert.equal(
            call.originResolution?.target,
            declaration.declKind === "parameter" ||
              declaration.declKind === "variable"
              ? "binding"
              : "declaration",
          );

          assert.equal(
            call.likely,
            declaration === imported ? "imported" : undefined,
          );

          assert.equal(source.slice(call.name_start, call.name_end), "leaf");
        }

        const references = facts.filter(
          (fact) =>
            fact.role === "ref" &&
            fact.name === "leaf" &&
            fact.referenceKind == null,
        );

        const key = facts.find(
          (fact) =>
            fact.name === "leaf" && fact.referenceKind === "property-key",
        );

        assert.ok(key);

        if (extension === "ts") {
          const contract = target("leaf: () => string }");

          assert.deepEqual(key.origin, {
            file: "entry.ts",
            symbol: contract.symbol,
          });

          assert.deepEqual(key.originResolution, {
            source: "typescript",
            target: "contract",
          });

          assert.notEqual(key.origin?.symbol, imported.symbol);

          assert.notEqual(key.origin?.symbol, destructuredParameter.symbol);
        }

        else assert.equal(key.origin, undefined);

        assert.equal(key.lib, undefined);

        assert.deepEqual(
          references.map((fact) => fact.origin),
          [imported, target('() => "reference"'), imported].map(
            (declaration) => ({
              file:
                declaration === imported
                  ? `dep.${extension}`
                  : `entry.${extension}`,
              symbol: declaration.symbol,
            }),
          ),
        );
      },
    );
  });
}
