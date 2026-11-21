import assert from "node:assert/strict";
import { it } from "node:test";
import type { FactsMap } from "../../../model/types.ts";
import {
  withFacts,
  factsOf,
  declaration,
  namePosition,
  referenceAt,
  assertContract,
  assertContractKeys,
  assertValueOrigin,
  assertCallOrigin,
  functionDeclaration,
} from "./property-key-fixture.ts";

function assertObjectBindings(factsMap: FactsMap, entry: string): void {
  const facts = factsOf(factsMap, "entry.ts");

  const contract = declaration(
    factsOf(factsMap, "contracts.ts"),
    "handler",
    "Options",
  );

  const callback = declaration(facts, "callback");

  assertContractKeys(
    facts,
    entry,
    [
      "{ handler }: Options",
      "{ handler: localHandler = fallback }",
      "{ handler: callback };",
      "consume({ handler: callback }); consume",
      " consume({ handler: callback });",
    ],
    contract,
    "contracts.ts",
  );

  assertValueOrigin(
    facts,
    entry,
    "handler: callback };",
    callback,
    "entry.ts",
  );

  const parameter = facts.find(
    (fact) =>
      fact.role === "decl" &&
      fact.declKind === "parameter" &&
      fact.name === "handler" &&
      fact.inFunction === "consume",
  );

  assert.ok(parameter);

  assertCallOrigin(
    facts,
    "handler",
    parameter,
    "entry.ts",
  );

  const local = declaration(facts, "localHandler");
  const fallback = declaration(facts, "fallback");

  assertValueOrigin(
    facts,
    entry,
    "= fallback }: Options",
    fallback,
    "entry.ts",
  );

  assertCallOrigin(
    facts,
    "localHandler",
    local,
    "entry.ts",
  );
}

it("resolves explicit and contextual object keys without replacing values", () => {
  const entry = `import type { Options } from "./contracts.ts";
export const callback = () => {};
export const fallback = () => {};
export function consume({ handler }: Options) { handler(); }
export function renamed({ handler: localHandler = fallback }: Options) { localHandler(); }
export const typed: Options = { handler: callback };
consume({ handler: callback }); consume({ handler: callback });`;

  withFacts(
    {
      "contracts.ts": "export type Options = { handler: () => void };",
      "entry.ts": entry,
    },
    (factsMap) => assertObjectBindings(factsMap, entry),
  );
});

it("keeps a shorthand key and its local value as separate facts at one range", () => {
  const entry = `type Options = { handler: () => void };
const handler = () => {};
function consume(options: Options) {}
consume({ handler });`;

  withFacts({ "entry.ts": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.ts");

    const start = namePosition(
      entry,
      "{ handler });",
      "handler",
    );

    const callback = functionDeclaration(facts, "handler");

    assertContract(
      referenceAt(
        facts,
        entry,
        start,
        "handler",
        true,
      ),
      declaration(
        facts,
        "handler",
        "Options",
      ),
      "entry.ts",
    );

    assert.deepEqual(
      referenceAt(
        facts,
        entry,
        start,
        "handler",
        false,
      ).origin,
      { file: "entry.ts", symbol: callback.symbol },
    );
  });
});
