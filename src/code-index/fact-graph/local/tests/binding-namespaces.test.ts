import assert from "node:assert/strict";
import { it } from "node:test";
import { withFixture } from "../../../../test/pipeline.ts";
import { buildFileGraph } from "../../../file-graph/build.ts";
import { createJavascriptPack } from "../../../lang/index.ts";
import { buildFactsMap } from "../../builder/build.ts";
import type { Fact } from "../../model/types.ts";

function withFacts(
  source: string,
  file: string,
  verify: (facts: Fact[]) => void,
): void {
  withFixture({ [file]: source }, (root) => {
    const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

    verify(buildFactsMap(fileMap)[file]!.facts);
  });
}

function declarationAt(
  facts: readonly Fact[],
  name: string,
  line: number,
): Fact {
  const declaration = facts.find(
    (fact) => fact.role === "decl" && fact.name === name && fact.line === line,
  );

  assert.ok(declaration, `${name} at line ${line}`);

  return declaration;
}

it("keeps generic parameters from resolving to an outer class", () => {
  const source = `class T {}
export function inspect<T>(value: T) {
  let other: T;
}
interface Box<T> { value: T; }
type Wrapped<T> = { value: T };
class Holder<T> { value: T; }
let outside: T;`;

  withFacts(
    source,
    "entry.ts",
    (facts) => {
      const references = facts.filter(
        (fact) => fact.role === "type" && fact.name === "T",
      );

      assert.deepEqual(
        references.map((fact) => fact.line),
        [2, 3, 5, 6, 7, 8],
      );

      assert.deepEqual(
        references.map((fact) => fact.origin),
        [2, 2, 5, 6, 7, 1].map((line) => ({
          file: "entry.ts",
          symbol: declarationAt(
            facts,
            "T",
            line,
          ).symbol,
        })),
      );
    },
  );
});

it("resolves enum values to the nearest runtime binding", () => {
  const source = `const State = "outer";
export function inspect() {
  enum State { Ready }
  const inside = State;
  return () => State;
}
const outside = State;`;

  withFacts(
    source,
    "entry.ts",
    (facts) => {
      const references = facts.filter(
        (fact) => fact.role === "ref" && fact.name === "State",
      );

      assert.deepEqual(
        references.map((fact) => fact.origin),
        [3, 3, 1].map((line) => ({
          file: "entry.ts",
          symbol: declarationAt(
            facts,
            "State",
            line,
          ).symbol,
        })),
      );
    },
  );
});

it("uses the value namespace for typeof a shadowing local variable", () => {
  const source = `class Value {}
export function inspect() {
  const Value = 1;
  let inside: typeof Value;
}
let outside: typeof Value;`;

  withFacts(
    source,
    "entry.ts",
    (facts) => {
      const references = facts.filter(
        (fact) => fact.role === "type" && fact.name === "Value",
      );

      assert.deepEqual(
        references.map((fact) => fact.origin),
        [3, 1].map((line) => ({
          file: "entry.ts",
          symbol: declarationAt(
            facts,
            "Value",
            line,
          ).symbol,
        })),
      );
    },
  );
});

it("distinguishes same-name type and value bindings in one scope", () => {
  const source = `type Value = string;
const Value = 1;
let annotation: Value;
let queried: typeof Value;
const used = Value;`;

  withFacts(
    source,
    "entry.ts",
    (facts) => {
      const references = facts.filter(
        (fact) => fact.role !== "decl" && fact.name === "Value",
      );

      assert.deepEqual(
        references.map((fact) => fact.origin),
        [1, 2, 2].map((line) => ({
          file: "entry.ts",
          symbol: declarationAt(
            facts,
            "Value",
            line,
          ).symbol,
        })),
      );
    },
  );
});

it("keeps a named class expression's type inside its own class", () => {
  const source = `class Inner {}
const Make = class Inner {
  field: Inner;
};
let outside: Inner;`;

  withFacts(
    source,
    "entry.ts",
    (facts) => {
      const references = facts.filter(
        (fact) => fact.role === "type" && fact.name === "Inner",
      );

      assert.deepEqual(
        references.map((fact) => fact.origin),
        [2, 1].map((line) => ({
          file: "entry.ts",
          symbol: declarationAt(
            facts,
            "Inner",
            line,
          ).symbol,
        })),
      );
    },
  );
});

it("keeps a same-name class expression's internal type separate from its const", () => {
  const source = `type Named = string;
const Named = class Named {
  field: Named;
};
let outside: Named;
const used = Named;`;

  withFacts(
    source,
    "entry.ts",
    (facts) => {
      const references = facts.filter(
        (fact) => fact.role !== "decl" && fact.name === "Named",
      );

      assert.deepEqual(
        references.map((fact) => fact.origin),
        [2, 1, 2].map((line) => ({
          file: "entry.ts",
          symbol: declarationAt(
            facts,
            "Named",
            line,
          ).symbol,
        })),
      );
    },
  );
});

it("keeps a const class alias out of the type namespace", () => {
  const source = `type Value = string;
const Value = class {};
let annotation: Value;
const used = Value;`;

  withFacts(
    source,
    "entry.ts",
    (facts) => {
      const references = facts.filter(
        (fact) => fact.role !== "decl" && fact.name === "Value",
      );

      assert.deepEqual(
        references.map((fact) => fact.origin),
        [1, 2].map((line) => ({
          file: "entry.ts",
          symbol: declarationAt(
            facts,
            "Value",
            line,
          ).symbol,
        })),
      );
    },
  );
});

it("keeps generic parameters from resolving to a same-name import", () => {
  const source = `import { T } from "./dependency.ts";
export function inspect<T>(value: T) {
  let other: T;
}
let outside: T;`;

  withFixture(
    {
      "entry.ts": source,
      "dependency.ts": "export class T {}",
    },
    (root) => {
      const { fileMap } = buildFileGraph(root, createJavascriptPack(root));
      const factsMap = buildFactsMap(fileMap);
      const facts = factsMap["entry.ts"]!.facts;

      const references = facts.filter(
        (fact) => fact.role === "type" && fact.name === "T",
      );

      assert.deepEqual(
        references.map((fact) => fact.line),
        [2, 3, 5],
      );

      const genericOrigin = {
        file: "entry.ts",
        symbol: declarationAt(
          facts,
          "T",
          2,
        ).symbol,
      };

      assert.deepEqual(references[0]?.origin, genericOrigin);
      assert.deepEqual(references[1]?.origin, genericOrigin);

      assert.deepEqual(references[2]?.origin, {
        file: "dependency.ts",
        symbol: declarationAt(
          factsMap["dependency.ts"]!.facts,
          "T",
          1,
        ).symbol,
      });
    },
  );
});

for (const extension of ["js", "ts"]) {
  it(`keeps named expression bindings inside the expression (${extension})`, () => {
    const file = `entry.${extension}`;

    const source = `const named = 1;
const run = function named() { return named; };
const outside = named;
const Box = 1;
const create = class Box { read() { return Box; } };
const outsideClass = Box;`;

    withFacts(
      source,
      file,
      (facts) => {
        for (const [name, lines] of [
          ["named", [2, 1]],
          ["Box", [5, 4]],
        ] as const) {
          const references = facts.filter(
            (fact) => fact.role === "ref" && fact.name === name,
          );

          assert.deepEqual(
            references.map((fact) => fact.origin),
            lines.map((line) => ({
              file,
              symbol: declarationAt(
                facts,
                name,
                line,
              ).symbol,
            })),
          );
        }
      },
    );
  });
}
