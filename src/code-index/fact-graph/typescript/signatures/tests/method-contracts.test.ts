/** Методы типовых контрактов: точные цели, перегрузки и сохранение индекса. */
import { it } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";
import {
  openIndex,
  readFactsMap,
  sqlFactsOfFile,
  writeRepo,
} from "../../../../../sqlite/store.ts";

for (const extension of ["js", "ts"]) {
  for (const separator of [";", ",", ""]) {
    it(`resolves inherited and same-name method contracts (${extension}, separator=${separator || "none"})`, () => {
      const contracts = `export interface Input { value: string }
export interface Worker {
  /** Метод контракта. */
  work<T extends Input>(input: T): Input /* разделитель */ ${separator}
}
export type Other = { work(): number ${separator} };
export interface Child extends Worker {}
export class Impl implements Worker {
  work<T extends Input>(input: T): Input { return input; }
}`;

      const imports =
        extension === "ts"
          ? 'import type { Worker, Other, Child, Input } from "./contracts.ts";'
          : `/**
 * @param {import("./contracts.ts").Worker} worker
 * @param {import("./contracts.ts").Other} other
 * @param {import("./contracts.ts").Child} child
 * @param {import("./contracts.ts").Input} input
 */`;

      const parameters =
        extension === "ts"
          ? "worker: Worker, other: Other, child: Child, input: Input"
          : "worker, other, child, input";

      const entry = `import { Impl } from "./contracts.ts";
export function work() { return "unrelated"; }
${imports}
export function run(${parameters}) {
  worker.work(input);
  other.work();
  child.work(input);
  const methods = [worker.work, other.work];
  new Impl().work(input);
  return methods;
}`;

      withFixture(
        {
          "contracts.ts": contracts,
          [`entry.${extension}`]: entry,
        },
        (root) => {
          const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
          const factsMap = buildFactsMap(fileMap);
          const declarations = factsMap["contracts.ts"]!.facts;
          const uses = factsMap[`entry.${extension}`]!.facts;

          const method = (owner: string) => {
            const declaration = declarations.find(
              (fact) =>
                fact.role === "decl" &&
                fact.name === "work" &&
                fact.inClass === owner,
            );

            assert.ok(declaration, owner);
            assert.equal(declaration.declKind, "method");
            assert.ok(declaration.signature?.startsWith("work"));

            return declaration;
          };

          const worker = method("Worker");
          const other = method("Other");
          const impl = method("Impl");

          assert.equal(
            worker.parent,
            declarations.find(
              (fact) => fact.role === "decl" && fact.name === "Worker",
            )?.symbol,
          );

          assert.equal(
            contracts
              .slice(worker.span_start, worker.span_end)
              .includes("Метод контракта"),
            true,
          );

          assert.ok(
            declarations.some(
              (fact) =>
                fact.role === "type" &&
                fact.name === "Input" &&
                fact.parent === worker.symbol,
            ),
          );

          const calls = uses.filter(
            (fact) => fact.role === "call" && fact.name === "work",
          );

          assert.equal(calls.length, 4);

          for (const [index, declaration] of [
            worker,
            other,
            worker,
            impl,
          ].entries()) {
            const call = calls[index]!;

            assert.deepEqual(call.origin, {
              file: "contracts.ts",
              symbol: declaration.symbol,
            });

            assert.equal(
              call.originResolution?.target,
              declaration === impl ? "declaration" : "contract",
            );
          }

          const references = uses.filter(
            (fact) => fact.role === "ref" && fact.name === "work",
          );

          assert.equal(references.length, 2);

          for (const [index, declaration] of [worker, other].entries()) {
            const reference = references[index]!;

            assert.deepEqual(reference.origin, {
              file: "contracts.ts",
              symbol: declaration.symbol,
            });

            assert.equal(reference.originResolution?.target, "contract");

            assert.equal(
              entry.slice(reference.name_start, reference.name_end),
              "work",
            );
          }

          const db = openIndex(path.join(root, "index.sqlite"));

          try {
            writeRepo(
              db,
              "app",
              {
                fileMap,
                factsMap,
                gitMap: {
                  commits: {},
                  blame: {},
                  decl_lines: {},
                  sha_points: {},
                },
                issueMap: { issues: {}, commit_issue: {} },
                chunkMap: { chunks: [] },
              },
              { root, at: "t" },
            );

            assert.deepEqual(readFactsMap(db, "app"), factsMap);

            assert.deepEqual(
              sqlFactsOfFile({ db, repo: "app" }, `entry.${extension}`),
              uses,
            );
          }

          finally {
            db.close();
          }
        },
      );
    });
  }
}

it("distinguishes a class method from a merged interface method", () => {
  withFixture(
    {
      "entry.ts": `export interface Worker { work(): string; }
export class Worker {
  work() { return "implementation"; }
  run() { return this.work(); }
}
new Worker().work();`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.ts"]!.facts;

      const owner = facts.find(
        (fact) => fact.role === "decl" && fact.declKind === "class",
      );

      assert.ok(owner);

      const method = facts.find(
        (fact) =>
          fact.role === "decl" &&
          fact.name === "work" &&
          fact.parent === owner.symbol,
      );

      assert.ok(method);

      const calls = facts.filter(
        (fact) => fact.role === "call" && fact.name === "work",
      );

      assert.equal(calls.length, 2);

      for (const call of calls) {
        assert.deepEqual(call.origin, {
          file: "entry.ts",
          symbol: method.symbol,
        });

        assert.equal(call.originResolution?.target, "declaration");
      }
    },
  );
});
