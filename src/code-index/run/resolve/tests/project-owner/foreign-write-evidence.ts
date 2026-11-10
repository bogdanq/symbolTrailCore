import assert from "node:assert/strict";
import path from "node:path";
import type { TestContext } from "node:test";
import { buildFactsMaps } from "../../../../fact-graph/builder/build.ts";
import type { FactsMap } from "../../../../fact-graph/model/types.ts";
import { fixture, observeContexts } from "./fixtures.ts";

export async function foreignWriteEvidence(
  test: TestContext,
  extension: string,
) {
  const f = fixture(
    test,
    {
      provider: {
        [`index.${extension}`]:
          "export function first() {} export function second() {} export const obj = { run: first };",
      },
      writer: {
        [`index.${extension}`]:
          'import { obj, second } from "provider"; obj.run = second;',
      },
      consumer: {
        [`index.${extension}`]: 'import { obj } from "provider"; obj.run();',
      },
    },
    false,
  );

  const snapshots = f.snapshots();
  const serial = buildFactsMaps(snapshots);
  const delivered = observeContexts(test);

  const parallel = await f.run();
  assert.deepEqual(parallel, serial);

  const consumer = delivered.find((context) =>
    Object.values(context.projects ?? {}).some((project) =>
      project.roots.includes("consumer"),
    ),
  );

  assert.ok(consumer);

  assert.deepEqual(
    new Set(consumer.snapshots.map((snapshot) => snapshot.name)),
    new Set(["consumer", "provider"]),
  );

  assert.ok(
    consumer.writeSites?.get("run")?.some(
      (site) =>
        site.file ===
        path.join(
          f.directory,
          "writer",
          `index.${extension}`,
        ),
    ),
  );

  assertForeignBinding(parallel, extension);
}

function assertForeignBinding(
  parallel: Record<string, FactsMap>,
  extension: string,
): void {
  const property = parallel.provider![`index.${extension}`]!.facts.find(
    (fact) => fact.role === "decl" && fact.name === "run",
  );

  const call = parallel.consumer![`index.${extension}`]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "run",
  );

  assert.ok(property);

  assert.deepEqual(call?.origin, {
    file: `index.${extension}`,
    symbol: property.symbol,
    repo: "provider",
  });

  assert.equal(call?.originResolution?.target, "binding");
}
