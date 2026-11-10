import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { fixture } from "./fixtures.ts";

export async function sharedConfiguredProject(
  test: TestContext,
  extension: string,
) {
  const f = fixture(
    test,
    {
      globals: {
        [`ambient.${extension}`]:
          "function globalFactory() { return { precise() { return 1; } }; }",
      },
      first: {
        [`index.${extension}`]:
          "export const first = globalFactory().precise();",
      },
      second: {
        [`index.${extension}`]:
          "export const second = globalFactory().precise();",
      },
    },
    true,
  );

  const initial = await f.run();
  assert.equal(f.pool.stats.workers, 1);
  assert.equal(f.pool.stats.apisCreated, 1);
  assert.equal(f.pool.stats.programsCreated, 1);
  assert.equal(f.pool.stats.owners[0]!.liveProgramCount, 1);
  assert.equal(f.pool.stats.owners[0]!.configuredRootCount, 3);
  assert.equal(f.pool.stats.owners[0]!.sourceFileCount, 3);

  for (const name of ["first", "second"]) {
    const call = initial[name]![`index.${extension}`]!.facts.find(
      (fact) => fact.role === "call" && fact.name === "precise",
    );

    assert.equal(call?.origin?.repo, "globals");
    assert.equal(call?.origin?.file, `ambient.${extension}`);
    assert.ok(call?.origin?.symbol);
  }

  const unchanged = await f.run();
  assert.deepEqual(unchanged, initial);
  assert.equal(f.pool.stats.programsCreated, 1);
  assert.ok(f.pool.stats.programsReused > 0);

  fs.writeFileSync(
    path.join(
      f.directory,
      "globals",
      `ambient.${extension}`,
    ),
    "function globalFactory() { return { precise() { return 2; } }; }",
  );

  const changed = await f.run();
  assert.equal(f.pool.stats.apisCreated, 1);
  assert.equal(f.pool.stats.programsCreated, 2);
  assert.ok(f.pool.stats.astReused >= 2);

  assert.deepEqual(
    changed,
    await buildFactsMapsInParallel(
      f.snapshots(),
      undefined,
      { jobs: 1 },
    ),
  );
}
