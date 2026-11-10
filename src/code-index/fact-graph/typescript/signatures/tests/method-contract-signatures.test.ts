/** Выбор перегрузок и fallback сигнатур методов типовых контрактов. */
import { it } from "node:test";
import assert from "node:assert/strict";
import { Checker } from "../../../../ts-runtime/sync.ts";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

it("reports a failed signature query and continues with later calls", (test) => {
  const warnings: string[] = [];
  const resolveSignature = Checker.prototype.getResolvedSignature;
  let attempts = 0;

  test.mock.method(
    Checker.prototype,
    "getSymbolAtLocation",
    () => undefined,
  );

  test.mock.method(
    Checker.prototype,
    "getSymbolAtPosition",
    () => undefined,
  );

  test.mock.method(
    Checker.prototype,
    "getResolvedSignature",
    function (this: Checker, ...args: Parameters<typeof resolveSignature>) {
      if (attempts++ === 0) throw new Error("signature unavailable");

      return resolveSignature.apply(this, args);
    },
  );

  test.mock.method(
    process,
    "emitWarning",
    (warning: string | Error) => {
      warnings.push(warning instanceof Error ? warning.message : warning);
    },
  );

  withFixture(
    {
      "entry.ts": `export interface Worker {
  first(): string;
  second(): string;
}
export function run(worker: Worker) {
  worker.first();
  worker.second();
}`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.ts"]!.facts;

      const calls = facts.filter((fact) => fact.role === "call");

      const second = facts.find(
        (fact) => fact.role === "decl" && fact.name === "second",
      );

      assert.equal(calls.length, 2);
      assert.ok(second);
      assert.equal(calls[0]!.origin, undefined);

      assert.deepEqual(calls[1]!.origin, {
        file: "entry.ts",
        symbol: second.symbol,
      });

      assert.deepEqual(calls[1]!.originResolution, {
        source: "signature",
        target: "contract",
      });

      assert.equal(warnings.length, 1);

      assert.match(
        warnings[0]!,
        /entry\.ts:6 \(first\): signature unavailable/,
      );
    },
  );
});

it("selects each indexed overload of an imported method contract", () => {
  const contracts = `export interface Worker {
  work(value: number): number;
  work(value: string): string;
}
export type Other = {
  work(value: number): number,
  work(value: string): string,
};
export interface Child extends Worker {}`;

  withFixture(
    {
      "contracts.ts": contracts,
      "entry.ts": `import type { Worker, Other, Child } from "./contracts";
export function run(worker: Worker, other: Other, child: Child) {
  worker.work(1); worker.work("x");
  other.work(1); other.work("x");
  child.work("x");
}`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);

      const methods = factsMap["contracts.ts"]!.facts.filter(
        (fact) => fact.role === "decl" && fact.declKind === "method",
      );

      assert.equal(methods.length, 4);
      assert.equal(new Set(methods.map((fact) => fact.symbol)).size, 4);

      const calls = factsMap["entry.ts"]!.facts.filter(
        (fact) => fact.role === "call" && fact.name === "work",
      );

      assert.equal(calls.length, 5);

      for (const [index, declaration] of [
        methods[0],
        methods[1],
        methods[2],
        methods[3],
        methods[1],
      ].entries()) {
        const call = calls[index]!;

        assert.deepEqual(call.origin, {
          file: "contracts.ts",
          symbol: declaration!.symbol,
        });

        assert.equal(call.originResolution?.target, "contract");
      }
    },
  );
});

it("resolves optional, unannotated and quoted methods through signature fallback", (test) => {
  test.mock.method(
    Checker.prototype,
    "getSymbolAtLocation",
    () => undefined,
  );

  test.mock.method(
    Checker.prototype,
    "getSymbolAtPosition",
    () => undefined,
  );

  withFixture(
    {
      "entry.ts": `export interface Worker {
  optional?(): string;
  unannotated() /* разделитель */ ;
  "quoted"(): string;
}
export function run(worker: Worker) {
  worker.optional?.();
  worker.unannotated();
  worker.quoted();
}`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.ts"]!.facts;

      const methods = facts.filter(
        (fact) => fact.role === "decl" && fact.declKind === "method",
      );

      const calls = facts.filter((fact) => fact.role === "call");

      assert.equal(methods.length, 3);
      assert.equal(calls.length, 3);

      for (const [index, call] of calls.entries()) {
        assert.deepEqual(call.origin, {
          file: "entry.ts",
          symbol: methods[index]!.symbol,
        });

        assert.deepEqual(call.originResolution, {
          source: "signature",
          target: "contract",
        });
      }
    },
  );
});

it("retains a constructor contract inside a method call", () => {
  withFixture(
    {
      "entry.ts": `export interface Factory { C: new () => object; }
export interface Worker { work(value: object): object; }
export function run(factory: Factory, worker: Worker) {
  return worker.work(new factory.C());
}`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.ts"]!.facts;

      const constructor = facts.find(
        (fact) => fact.role === "decl" && fact.name === "C",
      );

      const call = facts.find((fact) => fact.role === "call" && fact.isNew);

      assert.ok(constructor);
      assert.ok(call);

      assert.deepEqual(call.origin, {
        file: "entry.ts",
        symbol: constructor.symbol,
      });

      assert.deepEqual(call.originResolution, {
        source: "typescript",
        target: "contract",
      });
    },
  );
});
