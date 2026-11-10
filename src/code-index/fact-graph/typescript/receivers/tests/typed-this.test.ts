/** Типизированный this обычной функции сохраняет контракт полей во вложенных стрелках. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`resolves non-callable type and interface fields through nested arrows of a typed this function (${extension})`, () => {
    const entries: Record<string, string> = {};

    for (const contract of ["State", "Other"]) {
      const annotation =
        extension === "ts"
          ? `import type { ${contract} } from "./contracts";`
          : `/** @this {import("./contracts").${contract}} */`;

      const parameter = extension === "ts" ? `this: ${contract}` : "";

      entries[`${contract}.${extension}`] = `${annotation}
export function read(${parameter}) {
  const first = () => {
    const second = () => this.nested.value;
    this.nested.value = this.nested.value;
    return this.value + second();
  };
  return first();
}`;
    }

    withFixture(
      {
        "contracts.ts": `export interface State {
  value: number;
  nested: { value: number };
}
export type Other = {
  value: number;
  nested: { value: number };
};`,
        ...entries,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);
        const declarations = factsMap["contracts.ts"]!.facts;

        for (const contract of ["State", "Other"]) {
          const owner = declarations.find(
            (fact) => fact.role === "decl" && fact.name === contract,
          );

          assert.ok(owner);

          const nested = declarations.find(
            (fact) =>
              fact.role === "decl" &&
              fact.name === "nested" &&
              fact.parent === owner.symbol,
          );

          assert.ok(nested);

          const facts = factsMap[`${contract}.${extension}`]!.facts;

          for (const [receiver, parent, count] of [
            ["this", owner, 1],
            ["this.nested", nested, 3],
          ] as const) {
            const property = declarations.find(
              (fact) =>
                fact.role === "decl" &&
                fact.name === "value" &&
                fact.parent === parent.symbol,
            );

            const uses = facts.filter(
              (fact) =>
                fact.role === "ref" &&
                fact.name === "value" &&
                fact.object === receiver,
            );

            assert.ok(property);
            assert.equal(property.declKind, "variable");
            assert.equal(uses.length, count);

            for (const use of uses) {
              assert.deepEqual(use.origin, {
                file: "contracts.ts",
                symbol: property.symbol,
              });

              assert.equal(use.originResolution?.target, "contract");
            }

            assert.deepEqual(
              uses.map((use) => use.access).sort(),
              receiver === "this" ? ["read"] : ["read", "read", "write"],
            );
          }
        }
      },
    );
  });
}
