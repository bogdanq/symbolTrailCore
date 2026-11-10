import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../../lang/index.ts";
import { buildFactsMap } from "../../../builder/build.ts";

for (const extension of ["js", "ts"]) {
  it(`retains one class field binding across repeated this assignments (${extension})`, () => {
    const provider =
      extension === "js"
        ? `/** @template T */
export class State {
  /** @param {T} value */
  constructor(value) { this.context = value; }
  /** @param {T} value */
  replace(value) { this.context = value; }
}`
        : `export class State<T> {
  context: T;
  constructor(value: T) { this.context = value; }
  replace(value: T) { this.context = value; }
}`;

    withFixture(
      {
        [`state.${extension}`]: provider,
        [`entry.${extension}`]: `import { State } from "./state";
const state = new State("first");
state.replace("second");
export function read() { return state.context; }`,
        "tsconfig.json": JSON.stringify({
          compilerOptions: { strict: true, allowJs: true, checkJs: true },
          include: ["**/*"],
        }),
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        const facts = buildFactsMap(fileMap);

        const field = facts[`state.${extension}`]!.facts.find(
          (fact) => fact.role === "decl" && fact.name === "context",
        );

        const reference = facts[`entry.${extension}`]!.facts.find(
          (fact) => fact.role === "ref" && fact.name === "context",
        );

        assert.ok(field?.symbol);

        assert.deepEqual(reference?.origin, {
          file: `state.${extension}`,
          symbol: field.symbol,
        });

        assert.equal(reference?.originResolution?.target, "binding");
      },
    );
  });

  it(`does not choose one declaration for an ambiguous union property (${extension})`, () => {
    const annotation =
      extension === "ts"
        ? 'value: import("./types").Left | import("./types").Right'
        : "value";

    const documentation =
      extension === "js"
        ? '/** @param {import("./types").Left | import("./types").Right} value */\n'
        : "";

    const code = `import { overloaded } from "./types";
${documentation}export function inspect(${annotation}) {
  const mixed = value.shared;
  const discriminator = value.kind;
  const inherited = value.stable;
  value.run();
  if (value.kind === "left") {
    return value.shared;
  }
}
function first() { return 1; }
function second() { return "second"; }
const leftObject = { invoke: first };
const rightObject = { invoke: second };
export function choose(flag${extension === "ts" ? ": boolean" : ""}) {
  const candidate = flag ? leftObject : rightObject;
  leftObject.invoke();
  return candidate.invoke();
}
overloaded(1);`;

    withFixture(
      {
        "types.ts": `export interface Base { stable: number }
export interface Left extends Base { kind: "left"; shared: number; run(): number }
export interface Right extends Base { kind: "right"; shared: number; run(): number }
export function overloaded(value: string): string;
export function overloaded(value: number): number;
export function overloaded(value: unknown) { return value; }`,
        [`entry.${extension}`]: code,
        "tsconfig.json": JSON.stringify({
          compilerOptions: { strict: true, allowJs: true, checkJs: true },
          include: ["**/*"],
        }),
      },
      (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

        const facts = buildFactsMap(fileMap);
        const entry = facts[`entry.${extension}`]!.facts;
        const contracts = facts["types.ts"]!.facts;

        for (const name of ["shared", "kind", "run"]) {
          const position = code.indexOf(`value.${name}`) + "value.".length;

          const ambiguous = entry.find(
            (fact) => fact.name === name && fact.name_start === position,
          );

          assert.ok(ambiguous, name);

          assert.equal(
            ambiguous.origin,
            undefined,
            name,
          );

          assert.equal(
            ambiguous.binding,
            undefined,
            name,
          );
        }

        const left = contracts.find(
          (fact) => fact.role === "decl" && fact.name === "Left",
        );

        const shared = contracts.find(
          (fact) => fact.parent === left?.symbol && fact.name === "shared",
        );

        const narrowed = entry.find(
          (fact) =>
            fact.name === "shared" &&
            fact.name_start ===
              code.lastIndexOf("value.shared") + "value.".length,
        );

        assert.ok(shared?.symbol);

        assert.deepEqual(narrowed?.origin, {
          file: "types.ts",
          symbol: shared.symbol,
        });

        const stable = contracts.find(
          (fact) => fact.role === "decl" && fact.name === "stable",
        );

        const inherited = entry.find(
          (fact) => fact.role === "ref" && fact.name === "stable",
        );

        assert.ok(stable?.symbol);

        assert.deepEqual(inherited?.origin, {
          file: "types.ts",
          symbol: stable.symbol,
        });

        const overload = entry.find(
          (fact) => fact.role === "call" && fact.name === "overloaded",
        );

        assert.ok(overload?.origin?.symbol);
        assert.equal(overload.origin.file, "types.ts");

        const ambiguousCall = entry.find(
          (fact) =>
            fact.name === "invoke" &&
            fact.name_start ===
              code.indexOf("candidate.invoke") + "candidate.".length,
        );

        assert.ok(ambiguousCall);
        assert.equal(ambiguousCall.origin, undefined);
        assert.equal(ambiguousCall.binding, undefined);

        const stableCall = entry.find(
          (fact) =>
            fact.name === "invoke" &&
            fact.name_start ===
              code.indexOf("leftObject.invoke") + "leftObject.".length,
        );

        const first = entry.find(
          (fact) => fact.role === "decl" && fact.name === "first",
        );

        assert.ok(first?.symbol);

        assert.deepEqual(stableCall?.origin, {
          file: `entry.${extension}`,
          symbol: first.symbol,
        });
      },
    );
  });
}

it("retains a class binding when a later assignment uses a literal element access", () => {
  withFixture(
    {
      "entry.js": `export class State {
  constructor(value) { this.context = value; }
  replace(value) { this["context"] = value; }
}
const state = new State(1);
state.context;`,
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap)["entry.js"]!.facts;

      const field = facts.find(
        (fact) => fact.role === "decl" && fact.name === "context",
      );

      const reference = facts.find(
        (fact) =>
          fact.role === "ref" &&
          fact.object === "state" &&
          fact.name === "context",
      );

      assert.ok(field?.symbol);

      assert.deepEqual(reference?.origin, {
        file: "entry.js",
        symbol: field.symbol,
      });

      assert.equal(reference?.originResolution?.target, "binding");
    },
  );
});
