import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { buildFactsMaps } from "../../../../fact-graph/builder/build.ts";
import { libCards } from "../../../../fact-graph/libraries/cards.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { OUTSIDE, assertCatalogsEqual, fixture } from "./fixtures.ts";

export async function crossRootContracts(test: TestContext, extension: string) {
  const snapshots = contractSnapshots(test, extension);

  const before = structuredClone(snapshots);
  const expected = buildFactsMaps(snapshots);

  for (const schedule of ["files", "affinity"] as const) {
    const actual = await buildFactsMapsInParallel(
      snapshots,
      undefined,
      { jobs: 2, schedule },
    );

    assertCatalogsEqual(actual, expected);
    assert.deepEqual(snapshots, before);
    const entry = actual.app![`entry.${extension}`]!.facts;

    assert.equal(
      entry.find((fact) => fact.role === "call" && fact.name === "precise")
        ?.origin?.repo,
      "lib",
    );

    assert.equal(
      entry.find((fact) => fact.role === "call" && fact.name === "localOnly")
        ?.origin?.file,
      `globals.${extension}`,
    );

    assert.equal(libCards(actual.app!).length, 3);

    assert.deepEqual(
      libCards(actual.app!).filter((card) => card.signature == null),
      [
        {
          pkg: "outside",
          name: "external",
          symbol: "index.d.ts/external().",
        },
      ],
    );

    assert.ok(
      libCards(actual.app!).some((card) =>
        card.signature?.includes("value: number"),
      ),
    );

    assert.ok(
      libCards(actual.app!).some((card) =>
        card.signature?.includes("value: string"),
      ),
    );
  }
}

function contractSnapshots(test: TestContext, extension: string) {
  const snapshots = fixture(test, {
    lib: {
      "package.json": '{"name":"@fixture/lib"}',
      [`index.${extension}`]: 'export * from "./model";',
      [`model.${extension}`]:
        "export class Base { work() { return 1; } }\nexport function create() { return { precise() { return 1; } }; }",
    },
    app: {
      ...OUTSIDE,
      [`globals.${extension}`]:
        "function globalMake() { return new class { localOnly() {} }; }",
      [`entry.${extension}`]: [
        'import { Base, create } from "@fixture/lib";',
        'import { external } from "outside";',
        "export class Child extends Base { work() { return 2; } }",
        "export const result = external(create().precise());",
        "globalMake().localOnly();",
      ].join("\n"),
      [`stable.${extension}`]:
        'import { external } from "outside";\nexport const stable = external("text");',
    },
  });

  return snapshots;
}
