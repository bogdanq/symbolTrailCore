import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves imported enum members through aliases and namespaces (${extension})`, () => {
    const code = `import { Suggestions as Operation, Mode } from "./barrel";
import * as Ops from "./operations";
import { Other } from "./operations";
Operation.InsertBefore;
Operation.InsertAfter;
Operation.Replace;
Operation.Remove;
Operation.Quoted;
Ops.Operation.InsertBefore;
Mode.InsertBefore;
Other.InsertBefore;`;

    withFixture(
      {
        "operations.ts": `export enum Operation {
  InsertBefore,
  InsertAfter = 4,
  Replace = InsertAfter + 1,
  Remove = "remove",
  "Quoted" = "quoted",
}
export const enum Mode { InsertBefore = 1 }
export enum Other { InsertBefore = 20 }
export const local = Operation.InsertBefore;`,
        "barrel.ts":
          'export { Operation as Suggestions, Mode } from "./operations";',
        [`entry.${extension}`]: code,
        "tsconfig.json": JSON.stringify({
          compilerOptions: { strict: true, allowJs: true, checkJs: true },
          include: ["**/*"],
        }),
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        const facts = buildFactsMap(fileMap);
        const declarations = facts["operations.ts"]!.facts;
        const entry = facts[`entry.${extension}`]!.facts;

        for (const [expression, ownerName, memberName] of [
          ["Operation.InsertBefore", "Operation", "InsertBefore"],
          ["Operation.InsertAfter", "Operation", "InsertAfter"],
          ["Operation.Replace", "Operation", "Replace"],
          ["Operation.Remove", "Operation", "Remove"],
          ["Operation.Quoted", "Operation", "Quoted"],
          ["Ops.Operation.InsertBefore", "Operation", "InsertBefore"],
          ["Mode.InsertBefore", "Mode", "InsertBefore"],
          ["Other.InsertBefore", "Other", "InsertBefore"],
        ] as const) {
          const owner = declarations.find(
            (fact) => fact.role === "decl" && fact.name === ownerName,
          );

          const member = declarations.find(
            (fact) =>
              fact.role === "decl" &&
              fact.name === memberName &&
              fact.parent === owner?.symbol,
          );

          const position =
            code.indexOf(expression) + expression.lastIndexOf(memberName);

          const reference = entry.find(
            (fact) => fact.role === "ref" && fact.name_start === position,
          );

          assert.ok(member?.symbol, expression);
          assert.ok(reference, expression);

          assert.deepEqual(reference.origin, {
            file: "operations.ts",
            symbol: member.symbol,
          });

          assert.deepEqual(reference.originResolution, {
            source: "typescript",
            target: "binding",
          });
        }

        const local = declarations.find(
          (fact) => fact.role === "ref" && fact.object === "Operation",
        );

        const operation = declarations.find(
          (fact) => fact.role === "decl" && fact.name === "Operation",
        );

        const insertBefore = declarations.find(
          (fact) =>
            fact.role === "decl" &&
            fact.name === "InsertBefore" &&
            fact.parent === operation?.symbol,
        );

        assert.ok(insertBefore);

        assert.deepEqual(local?.origin, {
          file: "operations.ts",
          symbol: insertBefore.symbol,
        });
      },
    );
  });
}

it("keeps enum initializer bindings separate from outer names", () => {
  const code = `const First = 99;
enum Operation {
  First = 1,
  Second = First + 1,
}
enum Other { First = 2 }
export const outer = First;
export const local = Operation.First;
export const other = Other.First;`;

  withFixture({ "entry.ts": code }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

    const facts = buildFactsMap(fileMap)["entry.ts"]!.facts;

    const first = facts.filter(
      (fact) => fact.role === "decl" && fact.name === "First",
    );

    assert.equal(first.length, 3);
    assert.equal(new Set(first.map((fact) => fact.symbol)).size, 3);

    for (const [expression, ownerName] of [
      ["First + 1", "Operation"],
      ["Operation.First", "Operation"],
      ["Other.First", "Other"],
      ["outer = First", undefined],
    ] as const) {
      const owner = facts.find(
        (fact) => fact.role === "decl" && fact.name === ownerName,
      );

      const target = first.find((fact) => fact.parent === owner?.symbol);

      const position =
        code.indexOf(expression) + expression.lastIndexOf("First");

      const reference = facts.find(
        (fact) => fact.role === "ref" && fact.name_start === position,
      );

      assert.ok(target, expression);

      assert.deepEqual(reference?.origin, {
        file: "entry.ts",
        symbol: target.symbol,
      });
    }
  });
});
