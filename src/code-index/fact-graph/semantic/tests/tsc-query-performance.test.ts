import assert from "node:assert/strict";
import path from "node:path";
import { it } from "node:test";
import { Checker, type Symbol } from "../../../ts-runtime/sync.ts";
import type { Node as TsNode } from "../../../ts-runtime/ast.ts";
import { withFixture, withRepoFixtures } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap, buildFactsMaps } from "../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  for (const failBatch of [false, true]) {
    it(`batches override symbols and reads base types once per class (${extension}, fallback=${failBatch})`, (test) => {
      const names = Array.from({ length: 12 }, (_, index) => `method${index}`);

      const methods = names.map((name) => `${name}() {}`).join("\n");
      const file = `derived.${extension}`;

      const source = `import { Base } from "./base";
export class Derived extends Base {
${methods}
other() {}
}`;

      const positions = new Set(
        [...names, "other"].map((name) => source.indexOf(`${name}()`)),
      );

      withFixture(
        {
          [`base.${extension}`]: `export class Base {
${methods}
}`,
          [file]: source,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const expected = buildFactsMap(fileMap);

          const originalSingle: (
            this: Checker,
            file: string,
            position: number,
          ) => Symbol | undefined = Checker.prototype.getSymbolAtPosition;

          const originalBatch: (
            this: Checker,
            file: string,
            positions: readonly number[],
          ) => (Symbol | undefined)[] = Checker.prototype.getSymbolAtPosition;

          const declaredType = Checker.prototype.getDeclaredTypeOfSymbol;

          const originalNodeSingle: (
            this: Checker,
            node: TsNode,
          ) => Symbol | undefined = Checker.prototype.getSymbolAtLocation;

          const originalNodeBatch: (
            this: Checker,
            nodes: readonly TsNode[],
          ) => (Symbol | undefined)[] = Checker.prototype.getSymbolAtLocation;

          let batches = 0;
          let compatibilityBatches = 0;
          let singles = 0;
          let declaredTypes = 0;

          test.mock.method(
            Checker.prototype,
            "getSymbolAtLocation",
            function (this: Checker, requested: TsNode | TsNode[]) {
              if (Array.isArray(requested)) {
                const overrideBatch = requested.some((node) => {
                  const source = node.getSourceFile();

                  return (
                    source &&
                    path.basename(source.fileName) === file &&
                    positions.has(node.getStart(source))
                  );
                });

                if (overrideBatch) {
                  batches += 1;

                  if (failBatch)
                    throw new Error("fixture: node batch unavailable");
                }

                return originalNodeBatch.call(this, requested);
              }

              return originalNodeSingle.call(this, requested);
            } as Checker["getSymbolAtLocation"],
          );

          test.mock.method(
            Checker.prototype,
            "getSymbolAtPosition",
            function (
              this: Checker,
              absolutePath: string,
              requested: number | number[],
            ) {
              const derived = path.basename(absolutePath) === file;

              if (Array.isArray(requested)) {
                if (derived && requested.some((pos) => positions.has(pos))) {
                  compatibilityBatches += 1;

                  if (failBatch) throw new Error("fixture: batch unavailable");
                }

                return originalBatch.call(
                  this,
                  absolutePath,
                  requested,
                );
              }

              if (derived && positions.has(requested)) singles += 1;

              return originalSingle.call(
                this,
                absolutePath,
                requested,
              );
            } as Checker["getSymbolAtPosition"],
          );

          test.mock.method(
            Checker.prototype,
            "getDeclaredTypeOfSymbol",
            function (this: Checker, symbol: Symbol) {
              if (symbol.name === "Derived") declaredTypes += 1;

              return declaredType.call(this, symbol);
            },
          );

          const actual = buildFactsMap(fileMap);

          const counts = JSON.stringify({
            batches,
            compatibilityBatches,
            singles,
            declaredTypes,
          });

          assert.equal(
            batches,
            1,
            counts,
          );

          assert.equal(compatibilityBatches, failBatch ? 1 : 0);
          assert.equal(singles, failBatch ? positions.size : 0);
          assert.equal(declaredTypes, 1);
          assert.deepEqual(actual, expected);

          for (const name of names) {
            const base = actual[`base.${extension}`]!.facts.find(
              (fact) => fact.role === "decl" && fact.name === name,
            );

            const derived = actual[file]!.facts.find(
              (fact) => fact.role === "decl" && fact.name === name,
            );

            assert.ok(base);
            assert.equal(derived?.overrides, base.symbol);
          }

          const other = actual[file]!.facts.find(
            (fact) => fact.role === "decl" && fact.name === "other",
          );

          assert.ok(other);
          assert.equal(other.overrides, undefined);
        },
      );
    });
  }

  it(`keeps distinct script globals isolated between snapshots (${extension})`, () => {
    const repos = Object.fromEntries(
      ["left", "right"].map((name) => [
        name,
        {
          [`maker.${extension}`]: `function make() {
  return new class { ${name}() {} };
}`,
          [`entry.${extension}`]: `export const result = make().${name}();`,
        },
      ]),
    );

    withRepoFixtures(repos, (directories) => {
      const snapshots = Object.entries(directories).map(([name, root]) => ({
        name,
        path: root,
        fileMap: buildFileGraph(root, createJavascriptPack(root)).fileMap,
      }));

      const maps = buildFactsMaps(snapshots);

      for (const name of ["left", "right"]) {
        const facts = maps[name]!;

        const declaration = facts[`maker.${extension}`]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === name,
        );

        const call = facts[`entry.${extension}`]!.facts.find(
          (fact) => fact.role === "call" && fact.name === name,
        );

        assert.ok(declaration);

        assert.deepEqual(call?.origin, {
          file: `maker.${extension}`,
          symbol: declaration.symbol,
        });
      }
    });
  });
}
