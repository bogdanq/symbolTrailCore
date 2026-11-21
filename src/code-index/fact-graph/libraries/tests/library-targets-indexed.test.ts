/** Индексные цели и SCIP не подменяют внешние import-binding. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  assertExternalFact,
  fileFacts,
  withLibraryFacts,
} from "./library-targets-fixture.ts";

it("keeps an indexed namespace import separate from its exported declarations", () => {
  withLibraryFacts(
    {
      "entry.ts": 'import * as ns from "./provider";\nns.work();',
      "provider.ts": "export function work() {}",
    },
    (facts) => {
      const declaration = fileFacts(facts, "entry.ts").find(
        (fact) => fact.role === "decl" && fact.name === "ns",
      );

      const receiver = fileFacts(facts, "entry.ts").find(
        (fact) => fact.role === "ref" && fact.name === "ns",
      );

      const call = fileFacts(facts, "entry.ts").find(
        (fact) => fact.role === "call" && fact.name === "work",
      );

      const provider = fileFacts(facts, "provider.ts").find(
        (fact) => fact.role === "decl" && fact.name === "work",
      );

      assert.ok(declaration);
      assert.ok(receiver);
      assert.ok(provider);
      assert.equal(declaration.origin, undefined);
      assert.equal(declaration.lib, undefined);

      assert.deepEqual(receiver.binding, {
        file: "entry.ts",
        symbol: declaration.symbol,
      });

      assert.deepEqual(call?.origin, {
        file: "provider.ts",
        symbol: provider.symbol,
      });
    },
  );
});

for (const extension of ["js", "ts"]) {
  it(`keeps external targets when SCIP points to an indexed namesake (${extension})`, () => {
    const entry = `entry.${extension}`;
    const local = `local.${extension}`;

    withLibraryFacts(
      {
        "node_modules/outside/package.json":
          '{"name":"outside","types":"index.d.ts"}',
        "node_modules/outside/index.d.ts": "export function fun(): void;",
        [entry]: 'import { fun } from "outside";\nfun();\nconst read = fun;',
        [local]: "export function fun() {}",
        "index.scip.json": JSON.stringify({
          documents: [
            {
              relative_path: local,
              occurrences: [
                { range: [0, 16, 19], symbol: "fun", symbol_roles: 1 },
              ],
            },
            {
              relative_path: entry,
              occurrences: [
                { range: [1, 0, 3], symbol: "fun" },
                { range: [2, 13, 16], symbol: "fun" },
              ],
            },
          ],
        }),
      },
      (facts) => {
        assertExternalFact(
          facts,
          entry,
          "call",
          "fun",
          2,
        );

        assertExternalFact(
          facts,
          entry,
          "ref",
          "fun",
          3,
        );
      },
    );
  });
}
