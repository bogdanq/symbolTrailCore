/** Локальная цель this-поля сохраняется при недоступном TSC и посторонних SCIP occurrences. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { Checker } from "../../../ts-runtime/sync.ts";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";

it("keeps a local this field when SCIP only defines an unrelated nearby function", () => {
  const file = "entry.ts";
  const definition = "function value() {}";
  const column = definition.indexOf("value");

  withFixture(
    {
      [file]: `class Box {
  initialize = () => { this.value = 12; };
  read() { return this.value; }
}
${definition}
`,
      "index.scip.json": JSON.stringify({
        documents: [
          {
            relative_path: file,
            occurrences: [
              {
                range: [4, column, column + "value".length],
                symbol: "unrelated-value",
                symbol_roles: 1,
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
        (fact) =>
          fact.role === "decl" &&
          fact.name === "value" &&
          fact.declKind === "variable",
      );

      const reference = facts.find(
        (fact) => fact.role === "ref" && fact.name === "value",
      );

      assert.ok(field);
      assert.ok(reference);
      assert.deepEqual(reference.origin, { file, symbol: field.symbol });

      assert.deepEqual(reference.originResolution, {
        source: "local",
        target: "binding",
      });
    },
  );
});

for (const extension of ["js", "ts"]) {
  it(`keeps a this field fallback and local calls when TypeScript symbol queries fail (${extension})`, (t) => {
    t.mock.method(
      Checker.prototype,
      "getSymbolAtLocation",
      () => {
        throw new Error("TypeScript symbol query is unavailable");
      },
    );

    t.mock.method(
      Checker.prototype,
      "getSymbolAtPosition",
      () => {
        throw new Error("TypeScript symbol query is unavailable");
      },
    );

    const file = `entry.${extension}`;

    withFixture(
      {
        [file]: `function work() {}
class Box {
  run = work;
  read() { return this.run; }
}
work();
`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap)[file]!.facts;

        const field = facts.find(
          (fact) => fact.role === "decl" && fact.name === "run",
        );

        const work = facts.find(
          (fact) => fact.role === "decl" && fact.name === "work",
        );

        const reference = facts.find(
          (fact) => fact.role === "ref" && fact.name === "run",
        );

        const call = facts.find(
          (fact) => fact.role === "call" && fact.name === "work",
        );

        assert.ok(field);
        assert.ok(work);
        assert.ok(reference);
        assert.ok(call);
        assert.deepEqual(reference.origin, { file, symbol: field.symbol });
        assert.deepEqual(call.origin, { file, symbol: work.symbol });
      },
    );
  });
}
