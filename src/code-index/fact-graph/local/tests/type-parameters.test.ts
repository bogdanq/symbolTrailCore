import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack, extractFacts } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import { stampOrigin } from "../../index.ts";
import type { Fact } from "../../model/types.ts";

function declarationAt(
  facts: readonly Fact[],
  name: string,
  line: number,
): Fact {
  const declarations = facts.filter(
    (fact) => fact.role === "decl" && fact.name === name && fact.line === line,
  );

  assert.equal(
    declarations.length,
    1,
    `${name} declaration at line ${line}`,
  );

  return declarations[0]!;
}

function assertTypeTargets(
  facts: readonly Fact[],
  name: string,
  expected: readonly (readonly [number, number])[],
): void {
  const references = facts.filter(
    (fact) => fact.role === "type" && fact.name === name,
  );

  assert.deepEqual(
    references.map((fact) => fact.line),
    expected.map(([line]) => line),
    `reference positions of ${name}`,
  );

  for (const [index, [line, declarationLine]] of expected.entries()) {
    const declaration = declarationAt(
      facts,
      name,
      declarationLine,
    );

    assert.deepEqual(
      references[index]?.origin,
      { file: "entry.ts", symbol: declaration.symbol },
      `${name} reference at line ${line}`,
    );
  }
}

it("does not import generic parameters through the fallback without a file map", () => {
  const provider = `const transform: <T>(value: T) => T = value => value;
export type Actual = string;`;

  const entry = `import type { T, Actual } from "./provider.ts";
let unavailable: T;
let available: Actual;`;

  const factsMap = {
    "provider.ts": extractFacts(provider, "provider.ts"),
    "entry.ts": extractFacts(entry, "entry.ts"),
  };

  const facts = factsMap["entry.ts"].facts;

  stampOrigin(
    "entry.ts",
    facts,
    new Map([
      ["T", { to: "provider.ts", importedName: "T" }],
      ["Actual", { to: "provider.ts", importedName: "Actual" }],
    ]),
    factsMap,
  );

  const generic = declarationAt(
    factsMap["provider.ts"].facts,
    "T",
    1,
  );

  assert.equal(generic.declKind, "type-parameter");

  const unavailable = facts.find(
    (fact) => fact.role === "type" && fact.name === "T",
  );

  assert.ok(unavailable);
  assert.deepEqual(unavailable.origin, { file: "provider.ts" });

  assert.deepEqual(unavailable.originResolution, {
    source: "import",
    target: "unresolved",
  });

  const actual = declarationAt(
    factsMap["provider.ts"].facts,
    "Actual",
    2,
  );

  const available = facts.find(
    (fact) => fact.role === "type" && fact.name === "Actual",
  );

  assert.ok(available);

  assert.deepEqual(available.origin, {
    file: "provider.ts",
    symbol: actual.symbol,
  });

  assert.deepEqual(available.originResolution, {
    source: "import",
    target: "contract",
  });
});

for (const deferTypes of [true, false]) {
  for (const extension of ["js", "ts"]) {
    it(`keeps generic parameters out of runtime bindings (${extension}, deferTypes=${deferTypes})`, () => {
      const generic = extension === "ts" ? "<T>" : "";
      const annotation = extension === "ts" ? ": T" : "";
      const file = `entry.${extension}`;

      const source = `const T = 1;
class Container${generic} {
  static T = 2;
  static read() { return this.T; }
  read(value${annotation}) { return T; }
}
function identity${generic}(value${annotation}) { return T; }
const outside = T;
class Missing${generic} {
  static read() { return this.T; }
}`;

      withFixture({ [file]: source }, (root) => {
        const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
        const facts = buildFactsMap(fileMap, { deferTypes })[file]!.facts;

        const references = facts.filter(
          (fact) => fact.role === "ref" && fact.name === "T",
        );

        assert.deepEqual(
          references.map((fact) => fact.line),
          [4, 5, 7, 8, 10],
        );

        assert.deepEqual(
          references.map((fact) => fact.origin),
          [3, 1, 1, 1, undefined].map((line) =>
            line == null
              ? undefined
              : {
                  file,
                  symbol: declarationAt(
                    facts,
                    "T",
                    line,
                  ).symbol,
                },
          ),
        );
      });
    });
  }

  it(`resolves all fourteen K/T uses in LRUCache and last (deferTypes=${deferTypes})`, () => {
    const source = `class LRUCache<K, T> {
  values: Array<[K, T | Error]> = [];
  get(key: K): T | null {
    const entry: [K, T] = this.values[0] as [K, T];
    return entry[1] as T;
  }
  push(key: K, value: T): void {}
}
function last<T>(array: Array<T>): T {
  return array[array.length - 1] as T;
}`;

    withFixture({ "entry.ts": source }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap, { deferTypes })["entry.ts"]!.facts;

      assertTypeTargets(
        facts,
        "K",
        [
          [2, 1],
          [3, 1],
          [4, 1],
          [4, 1],
          [7, 1],
        ],
      );

      assertTypeTargets(
        facts,
        "T",
        [
          [2, 1],
          [3, 1],
          [4, 1],
          [4, 1],
          [5, 1],
          [7, 1],
          [9, 9],
          [9, 9],
          [10, 9],
        ],
      );

      const classDeclaration = declarationAt(
        facts,
        "LRUCache",
        1,
      );

      const functionDeclaration = declarationAt(
        facts,
        "last",
        9,
      );

      for (const name of ["K", "T"]) {
        const parameter = declarationAt(
          facts,
          name,
          1,
        );

        assert.equal(parameter.declKind, "type-parameter");
        assert.equal(parameter.parent, classDeclaration.symbol);
      }

      const parameter = declarationAt(
        facts,
        "T",
        9,
      );

      assert.equal(parameter.declKind, "type-parameter");
      assert.equal(parameter.parent, functionDeclaration.symbol);
    });
  });

  it(`restores generic scopes after nested functions and methods (deferTypes=${deferTypes})`, () => {
    const source = `type T = string;
class Container<T> {
  field: T;
  method<T>(value: T): T {
    const nested = <T,>(input: T): T => input;
    const after: T = value;
    return after;
  }
  after: T;
}
function sibling<T>(value: T): T { return value; }
let outside: T;
function noGeneric(value: T): T { return value; }`;

    withFixture({ "entry.ts": source }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap, { deferTypes })["entry.ts"]!.facts;

      assertTypeTargets(
        facts,
        "T",
        [
          [3, 2],
          [4, 4],
          [4, 4],
          [5, 5],
          [5, 5],
          [6, 4],
          [9, 2],
          [11, 11],
          [11, 11],
          [12, 1],
          [13, 1],
          [13, 1],
        ],
      );

      const genericDeclarations = [2, 4, 5, 11].map((line) =>
        declarationAt(
          facts,
          "T",
          line,
        ),
      );

      assert.equal(
        new Set(genericDeclarations.map((fact) => fact.symbol)).size,
        4,
      );
    });
  });

  it(`separates same-line generic function types (deferTypes=${deferTypes})`, () => {
    const source = `type T = string;
type Pair = [<T>(value: T) => T, <T>(value: T) => T];
let outside: T;`;

    withFixture({ "entry.ts": source }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap, { deferTypes })["entry.ts"]!.facts;

      const declarations = facts.filter(
        (fact) => fact.role === "decl" && fact.name === "T" && fact.line === 2,
      );

      const references = facts.filter(
        (fact) => fact.role === "type" && fact.name === "T",
      );

      assert.equal(declarations.length, 2);
      assert.notEqual(declarations[0]!.symbol, declarations[1]!.symbol);

      assert.deepEqual(
        references.map((fact) => fact.origin),
        [
          declarations[0]!,
          declarations[0]!,
          declarations[1]!,
          declarations[1]!,
          declarationAt(
            facts,
            "T",
            1,
          ),
        ].map((fact) => ({ file: "entry.ts", symbol: fact.symbol })),
      );
    });
  });

  it(`resolves constraints, defaults and signature parameters in their own scopes (deferTypes=${deferTypes})`, () => {
    const source = `type Base = { id: number };
type T = string;
interface Box<T extends Base = Base> {
  value: T;
  map<T extends Base = Base>(value: T): T;
  after: T;
}
type Project<T extends Base = Base, U = T> =
  <T extends U = U>(value: T) => T;
interface Callable {
  <T extends Base>(value: T): T;
  new<T extends Base>(value: T): Box<T>;
  outside: T;
}
let outside: T;`;

    withFixture({ "entry.ts": source }, (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const facts = buildFactsMap(fileMap, { deferTypes })["entry.ts"]!.facts;

      assertTypeTargets(
        facts,
        "T",
        [
          [4, 3],
          [5, 5],
          [5, 5],
          [6, 3],
          [8, 8],
          [9, 9],
          [9, 9],
          [11, 11],
          [11, 11],
          [12, 12],
          [12, 12],
          [13, 2],
          [15, 2],
        ],
      );

      assertTypeTargets(
        facts,
        "U",
        [
          [9, 8],
          [9, 8],
        ],
      );

      assertTypeTargets(
        facts,
        "Base",
        [
          [3, 1],
          [3, 1],
          [5, 1],
          [5, 1],
          [8, 1],
          [8, 1],
          [11, 1],
          [12, 1],
        ],
      );
    });
  });
}
