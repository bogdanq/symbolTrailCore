import assert from "node:assert/strict";
import { it } from "node:test";
import { Checker, type Symbol, type Type } from "../../../ts-runtime/sync.ts";
import type { Node as TsNode } from "../../../ts-runtime/ast.ts";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../build.ts";
import { identOffset } from "../../resolution/origin.ts";
import type { Fact } from "../../model/types.ts";

for (const extension of ["js", "ts"]) {
  it(`retains symbol origins when a batched symbol query fails (${extension})`, (t) => {
    const file = `entry.${extension}`;

    withFixture(
      {
        [`service.${extension}`]: `export class Service { execute() {} }
export function createService() { return new Service(); }`,
        [file]: `import { createService } from "./service";
export function run() {
  const service = createService();
  service.execute();
  service.execute();
}
function actions() { return [run]; }
const [callback] = actions();
void callback;
void callback;`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const expected = buildFactsMap(fileMap);

        const original: (
          this: Checker,
          file: string,
          position: number,
        ) => Symbol | undefined = Checker.prototype.getSymbolAtPosition;

        const originalAtNode: (
          this: Checker,
          node: TsNode,
        ) => Symbol | undefined = Checker.prototype.getSymbolAtLocation;

        let batches = 0;
        let nodeBatches = 0;
        const singles: number[] = [];

        t.mock.method(
          Checker.prototype,
          "getSymbolAtLocation",
          function (this: Checker, requested: TsNode | TsNode[]) {
            if (Array.isArray(requested)) {
              nodeBatches++;
              throw new Error("fixture: node batch unavailable");
            }

            return originalAtNode.call(this, requested);
          } as Checker["getSymbolAtLocation"],
        );

        t.mock.method(
          Checker.prototype,
          "getSymbolAtPosition",
          function (this: Checker, path: string, positions: number | number[]) {
            if (Array.isArray(positions)) {
              batches++;
              throw new Error("fixture: batch unavailable");
            }

            singles.push(positions);

            return original.call(
              this,
              path,
              positions,
            );
          } as Checker["getSymbolAtPosition"],
        );

        const actual = buildFactsMap(fileMap);

        assert.ok(nodeBatches > 0);
        assert.ok(batches > 0);
        assert.ok(singles.length > 0);
        assert.deepEqual(actual, expected);

        const facts = actual[file]?.facts;
        assert.ok(facts);

        const binding = facts.find(
          (fact) => fact.name === "callback" && fact.role === "decl",
        );

        assert.ok(binding?.span_start != null);

        assert.equal(
          singles.filter((position) => position === binding.span_start).length,
          1,
        );

        const calls = facts.filter(
          (fact) => fact.role === "call" && fact.name === "execute",
        );

        assert.equal(calls.length, 2);

        assert.ok(
          calls.every(
            (fact) =>
              fact.origin?.file === `service.${extension}` &&
              fact.originResolution?.source === "typescript",
          ),
        );
      },
    );
  });

  it(`keeps preparsed nested values independent of the enriched result (${extension})`, () => {
    const file = `entry.${extension}`;

    withFixture({ [file]: "external(arg);" }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

      const fact: Fact = {
        role: "call",
        name: "external",
        symbol: `${file}///external/call`,
        line: 1,
        args: ["arg"],
        origin: { file: "target.ts", symbol: "target.ts///external/function" },
        binding: { file, symbol: `${file}///external/variable` },
        originResolution: { source: "typescript", target: "declaration" },
        lib: { pkg: "fixture", name: "external", i: 0 },
      };

      const before = structuredClone(fact);
      const preparsed = new Map([[file, { facts: [fact], bindings: [] }]]);
      const first = buildFactsMap(fileMap, { preparsed, deferTypes: true });
      const result = first[file]!.facts[0]!;

      result.args!.push("changed");
      result.origin!.symbol = "changed";
      result.binding!.symbol = "changed";
      result.originResolution!.target = "unresolved";
      result.lib!.name = "changed";
      assert.deepEqual(fact, before);

      const second = buildFactsMap(fileMap, { preparsed, deferTypes: true });

      assert.deepEqual(second[file]!.facts, [before]);
    });
  });

  it(`retains likely any when a batched type query fails (${extension})`, (t) => {
    const annotation = extension === "ts" ? ": any" : "";
    const file = `entry.${extension}`;

    withFixture(
      {
        [file]: `export function run(value${annotation}) { value.missing(); value.other(); }`,
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const expected = buildFactsMap(fileMap);

        const original: (this: Checker, node: TsNode) => Type | undefined =
          Checker.prototype.getTypeAtLocation;

        let batches = 0;
        let singles = 0;
        let signatureQueries = 0;
        const signature = Checker.prototype.getResolvedSignature;

        t.mock.method(
          Checker.prototype,
          "getResolvedSignature",
          function (this: Checker, node: TsNode) {
            signatureQueries++;

            return signature.call(this, node);
          },
        );

        t.mock.method(
          Checker.prototype,
          "getTypeAtLocation",
          function (this: Checker, node: TsNode | readonly TsNode[]) {
            if (Array.isArray(node)) {
              batches++;
              throw new Error("fixture: batch unavailable");
            }

            singles++;

            return original.call(this, node as TsNode);
          } as Checker["getTypeAtLocation"],
        );

        const actual = buildFactsMap(fileMap);

        assert.ok(batches > 0);
        assert.ok(singles > 0);

        assert.equal(
          signatureQueries,
          0,
          "any methods have no signature declaration",
        );

        assert.deepEqual(actual, expected);

        const calls = actual[file]!.facts.filter(
          (fact) => fact.role === "call",
        );

        assert.equal(calls.length, 2);
        assert.ok(calls.every((fact) => fact.likely === "any" && !fact.origin));
      },
    );
  });
}

it("preserves legacy offsets for Unicode, empty and literal metacharacter names", () => {
  const names = [
    "",
    "name",
    "a.b",
    "é",
    "λλ",
    "λ",
    "😀",
    "$",
    "_",
    "[x]",
    "a?b",
    "a\\b",
    "\n",
  ];

  const parts = ["", "x", "0", "_", "$", ".", " ", "é", "λ", "😀", "\r", "\n"];

  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const previous = new RegExp(
      `(?:^|[^A-Za-z0-9_$])(${escaped})(?:$|[^A-Za-z0-9_$])`,
    );

    for (const prefix of parts) {
      for (const suffix of parts) {
        const source = `${prefix}${name}${name}${suffix}`;
        const newline = source.indexOf("\n");
        const line = newline < 0 ? source : source.slice(0, newline + 1);
        const match = previous.exec(line);

        const offset = match
          ? match.index + (match[0].startsWith(name) ? 0 : 1)
          : undefined;

        const fact: Fact = { role: "ref", name, symbol: "fixture", line: 2 };

        assert.equal(
          identOffset(`header\n${source}`, fact),
          offset == null ? undefined : "header\n".length + offset,
          JSON.stringify({ name, source }),
        );
      }
    }
  }
});

it("keeps JSDoc spans on exports visited inside an ambient namespace", () => {
  const source = `declare namespace Space {
  /** Документация контракта. */
  export interface Contract { value: string }
}`;

  withFixture({ "entry.ts": source }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
    const facts = buildFactsMap(fileMap, { deferTypes: true });

    const contract = facts["entry.ts"]!.facts.find(
      (fact) => fact.role === "decl" && fact.name === "Contract",
    );

    assert.ok(contract);
    assert.equal(contract.span_start, source.indexOf("/**"));
  });
});
