/** Контрактные ключи не запрашивают лексический символ; привязки сохраняются. */
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { Checker, type Symbol } from "../../../../ts-runtime/sync.ts";
import type { Node as TsNode } from "../../../../ts-runtime/ast.ts";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

function recordSymbolQueries(test: TestContext, failBatch: boolean): number[] {
  const requestedPositions: number[] = [];

  const single: (
    this: Checker,
    file: string,
    position: number,
  ) => Symbol | undefined = Checker.prototype.getSymbolAtPosition;

  const batch: (
    this: Checker,
    file: string,
    positions: readonly number[],
  ) => (Symbol | undefined)[] = Checker.prototype.getSymbolAtPosition;

  const atNode: (this: Checker, node: TsNode) => Symbol | undefined =
    Checker.prototype.getSymbolAtLocation;

  const atNodes: (
    this: Checker,
    nodes: readonly TsNode[],
  ) => (Symbol | undefined)[] = Checker.prototype.getSymbolAtLocation;

  test.mock.method(
    Checker.prototype,
    "getSymbolAtLocation",
    function (this: Checker, requested: TsNode | TsNode[]) {
      const nodes = Array.isArray(requested) ? requested : [requested];

      for (const node of nodes) {
        const source = node.getSourceFile();

        if (source?.fileName.endsWith("/entry.ts"))
          requestedPositions.push(node.getStart(source));
      }

      if (failBatch && Array.isArray(requested))
        throw new Error("fixture: node batch unavailable");

      return Array.isArray(requested)
        ? atNodes.call(this, requested)
        : atNode.call(this, requested);
    } as Checker["getSymbolAtLocation"],
  );

  test.mock.method(
    Checker.prototype,
    "getSymbolAtPosition",
    function (this: Checker, file: string, requested: number | number[]) {
      if (file.endsWith("/entry.ts")) {
        requestedPositions.push(
          ...(Array.isArray(requested) ? requested : [requested]),
        );

        if (failBatch && Array.isArray(requested))
          throw new Error("fixture: batch unavailable");
      }

      return Array.isArray(requested)
        ? batch.call(
            this,
            file,
            requested,
          )
        : single.call(
            this,
            file,
            requested,
          );
    } as Checker["getSymbolAtPosition"],
  );

  return requestedPositions;
}

for (const failBatch of [false, true]) {
  it(`queries lexical symbols only for ordinary references (fallback=${failBatch})`, (test) => {
    const entry = `import type { Options } from "./contracts.ts";
import { callback } from "./callback.ts";
export const object: Options = { handler: callback };`;

    const keyPosition = entry.indexOf("handler: callback");
    const valuePosition = keyPosition + "handler: ".length;
    const requestedPositions = recordSymbolQueries(test, failBatch);

    withFixture(
      {
        "contracts.ts": "export type Options = { handler: () => void };",
        "callback.ts": "export const callback = () => {};",
        "entry.ts": entry,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const factsMap = buildFactsMap(fileMap);
        const facts = factsMap["entry.ts"]?.facts;
        assert.ok(facts);

        const contract = factsMap["contracts.ts"]?.facts.find(
          (fact) => fact.role === "decl" && fact.name === "handler",
        );

        const key = facts.find((fact) => fact.referenceKind === "property-key");

        const value = facts.find(
          (fact) => fact.role === "ref" && fact.name_start === valuePosition,
        );

        assert.ok(contract && key && value);

        assert.deepEqual(key.origin, {
          file: "contracts.ts",
          symbol: contract.symbol,
        });

        assert.equal(key.originResolution?.target, "contract");
        assert.equal(value.binding?.file, "entry.ts");
        assert.equal(value.origin?.file, "callback.ts");

        assert.equal(
          requestedPositions.filter((position) => position === keyPosition)
            .length,
          0,
        );

        assert.ok(requestedPositions.includes(valuePosition));
      },
    );
  });
}
