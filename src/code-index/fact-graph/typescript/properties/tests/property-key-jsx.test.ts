import assert from "node:assert/strict";
import { it } from "node:test";
import type { FactsMap } from "../../../model/types.ts";
import {
  withFacts,
  factsOf,
  declaration,
  namePosition,
  referenceAt,
  referenceAtMarker,
  assertContract,
  assertContractKeys,
  assertValueOrigin,
  assertCallOrigin,
  functionDeclaration,
} from "./property-key-fixture.ts";

it("resolves JSX attribute keys separately from equal-named attribute values", () => {
  const entry = `type Props = { handler: () => void };
const handler = () => {};
function Component({ handler }: Props) { handler(); return null; }
export const view = <Component handler={handler} />;`;

  withFacts({ "entry.tsx": entry }, (factsMap) => {
    const facts = factsOf(factsMap, "entry.tsx");

    const keyStart = namePosition(
      entry,
      "handler={handler}",
      "handler",
    );

    const valueStart = keyStart + "handler={".length;

    assertContract(
      referenceAt(
        facts,
        entry,
        keyStart,
        "handler",
        true,
      ),
      declaration(
        facts,
        "handler",
        "Props",
      ),
      "entry.tsx",
    );

    const value = referenceAt(
      facts,
      entry,
      valueStart,
      "handler",
      false,
    );

    assert.equal(value.jsxAttr, "handler");

    const callback = functionDeclaration(facts, "handler");

    assert.deepEqual(value.origin, {
      file: "entry.tsx",
      symbol: callback.symbol,
    });

    assertContract(
      referenceAtMarker(
        facts,
        entry,
        "{ handler }: Props",
        "handler",
        true,
      ),
      declaration(
        facts,
        "handler",
        "Props",
      ),
      "entry.tsx",
    );
  });
});

function assertJSDocObjectReferences(
  factsMap: FactsMap,
  file: string,
  entry: string,
): void {
  const facts = factsOf(factsMap, file);

  const contract = declaration(
    factsOf(factsMap, "contracts.ts"),
    "handler",
    "Options",
  );

  assertContractKeys(
    facts,
    entry,
    [
      "{ handler: localHandler }",
      "object = { handler: callback }",
      "consume({ handler: callback });",
    ],
    contract,
    "contracts.ts",
  );

  const callback = declaration(facts, "callback");

  assertValueOrigin(
    facts,
    entry,
    "object = { handler: callback }",
    callback,
    file,
  );

  assertCallOrigin(
    facts,
    "localHandler",
    declaration(facts, "localHandler"),
    file,
  );
}

function assertJSDocJsxReferences(
  factsMap: FactsMap,
  file: string,
  entry: string,
): void {
  const facts = factsOf(factsMap, file);
  const callback = declaration(facts, "callback");

  assertContractKeys(
    facts,
    entry,
    ["{ handler: localProp }", "handler={callback}"],
    declaration(
      factsOf(factsMap, "contracts.ts"),
      "handler",
      "Props",
    ),
    "contracts.ts",
  );

  assertValueOrigin(
    facts,
    entry,
    "handler={callback}",
    callback,
    file,
  );

  assertCallOrigin(
    facts,
    "localProp",
    declaration(facts, "localProp"),
    file,
  );
}

for (const extension of ["js", "jsx"]) {
  it(`resolves imported named contracts from JSDoc (${extension})`, () => {
    const jsx =
      extension === "jsx"
        ? `
/** @param {import("./contracts.ts").Props} props */
function Component({ handler: localProp }) { localProp(); return null; }
export const view = <Component handler={callback} />;`
        : "";

    const entry = `const callback = () => {};
/** @param {import("./contracts.ts").Options} options */
export function consume({ handler: localHandler }) { localHandler(); }
/** @type {import("./contracts.ts").Options} */
export const object = { handler: callback };
consume({ handler: callback });${jsx}`;

    const file = `entry.${extension}`;

    withFacts(
      {
        "contracts.ts": `export type Options = { handler: () => void };
export type Props = { handler: () => void };`,
        [file]: entry,
      },
      (factsMap) => {
        assertJSDocObjectReferences(
          factsMap,
          file,
          entry,
        );

        if (extension === "jsx")
          assertJSDocJsxReferences(
            factsMap,
            file,
            entry,
          );
      },
    );
  });
}
