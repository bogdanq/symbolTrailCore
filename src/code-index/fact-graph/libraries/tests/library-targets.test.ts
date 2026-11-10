/** Внешние цели сохраняются после обычного TS-резолва значений и типов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  assertExternalFact,
  fileFacts,
  findFact,
  librarySignature,
  withLibraryFacts,
} from "./library-targets-fixture.ts";
import type { FactsMap } from "../../model/types.ts";

const VALUE_SOURCE = [
  'import { fun as localFun, callable, val, Cls, space } from "outside";',
  'import unnamed, { fun as sibling } from "outside/anonymous";',
  'import * as ns from "outside";',
  "localFun(1);",
  "const readFunction = localFun;",
  "const alias = localFun;",
  'alias("x");',
  "callable(1);",
  "const readValue = val;",
  "const readClass = Cls;",
  "new Cls();",
  "const readNamespace = ns;",
  "ns.fun(2);",
  "const readMember = ns.val;",
  "space.work();",
  "const readNested = space.item;",
  "unnamed();",
  "const readDefault = unnamed;",
  "const xs = [1];",
  "xs.find((value) => value > 0);",
  "const date = Date;",
  "function shadow(localFun) { localFun(); return localFun; }",
  'import { indexed } from "./local";',
  "indexed();",
  "const localRead = indexed;",
].join("\n");

const VALUE_TARGETS = [
  ["call", "localFun", 4, "fun"],
  ["ref", "localFun", 5, "fun"],
  ["ref", "localFun", 6, "fun"],
  ["call", "alias", 7, "fun"],
  ["call", "callable", 8, "callable"],
  ["ref", "val", 9, "val"],
  ["ref", "Cls", 10, "Cls"],
  ["call", "Cls", 11, "Cls"],
  ["ref", "ns", 12, "*"],
  ["call", "fun", 13, "fun"],
  ["ref", "val", 14, "val"],
  ["call", "work", 15, "work"],
  ["ref", "item", 16, "item"],
  ["call", "unnamed", 17, "default"],
  ["ref", "unnamed", 18, "default"],
] as const;

function assertLocalAndStandardTargets(factsMap: FactsMap, file: string): void {
  const facts = fileFacts(factsMap, file);

  for (const fact of facts.filter(
    (candidate) =>
      candidate.name === "find" ||
      candidate.name === "Date" ||
      candidate.inFunction === "shadow",
  )) {
    assert.equal(fact.lib, undefined);
  }

  const local = file.replace("entry.", "local.");

  const indexed = findFact(
    factsMap,
    local,
    "decl",
    "indexed",
  );

  for (const fact of facts.filter(
    (candidate) => candidate.name === "indexed",
  )) {
    assert.deepEqual(fact.origin, { file: local, symbol: indexed.symbol });
    assert.equal(fact.lib, undefined);
  }
}

for (const extension of ["js", "ts"]) {
  it(`resolves external values, namespaces and defaults (${extension})`, () => {
    const file = `entry.${extension}`;

    withLibraryFacts(
      {
        "node_modules/outside/anonymous.d.ts":
          'export default function (): void; export { fun } from "./index";',
        [file]: VALUE_SOURCE,
        [`local.${extension}`]: "export function indexed() {}",
      },
      (factsMap) => {
        for (const [role, name, line, target] of VALUE_TARGETS) {
          assertExternalFact(
            factsMap,
            file,
            role,
            name,
            line,
            target,
          );
        }

        assertLocalAndStandardTargets(factsMap, file);

        const calls = fileFacts(factsMap, file).filter(
          (fact) =>
            fact.role === "call" &&
            fact.line <= 7 &&
            (fact.name === "localFun" || fact.name === "alias"),
        );

        assert.equal(calls.length, 2);
        const [numberCall, stringCall] = calls;

        assert.ok(numberCall);
        assert.ok(stringCall);
        assert.match(librarySignature(factsMap, numberCall), /value: number/);
        assert.match(librarySignature(factsMap, stringCall), /value: string/);
      },
    );
  });
}

it("resolves external type-only imports and qualified types", () => {
  withLibraryFacts(
    {
      "entry.ts": [
        'import type { Options as Config, Value } from "outside";',
        'import type * as Types from "outside";',
        "export type Settings = Config;",
        "export type Scalar = Value;",
        "export type Qualified = Types.Options;",
      ].join("\n"),
    },
    (factsMap) => {
      assertExternalFact(
        factsMap,
        "entry.ts",
        "type",
        "Config",
        3,
        "Options",
      );

      assertExternalFact(
        factsMap,
        "entry.ts",
        "type",
        "Value",
        4,
      );

      assertExternalFact(
        factsMap,
        "entry.ts",
        "type",
        "Options",
        5,
      );
    },
  );
});
