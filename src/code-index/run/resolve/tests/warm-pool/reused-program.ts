import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import type { WarmSemanticPool } from "../../pool/warm-pool.ts";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { fixture, MEMORY, projectOwner } from "./fixtures.ts";

export async function reusedProgram(test: TestContext) {
  const f = fixture(test);
  const owner = f.pool();
  const initial = await f.run(owner);
  const { secondKey, secondOwner } = initialOwner(f, owner);

  const selected = {
    first: new Set<string>(),
    second: new Set(["index.ts", "helper.ts"]),
  };

  const same = await f.run(owner, {
    seedFacts: initial,
    resolveOnly: selected,
  });

  assert.deepEqual(same, initial);
  const warm = owner.stats;
  assert.equal(warm.created, 2);

  assert.equal(
    warm.owners.find((slot) => slot.root === secondKey)?.threadId,
    secondOwner.threadId,
  );

  assert.ok(warm.apisReused >= 1);
  assert.ok(warm.programsReused >= 1);

  fs.writeFileSync(
    path.join(f.roots[1]!.path, "helper.ts"),
    "export const value = 2;\n",
  );

  const edited = await f.run(owner, { seedFacts: same, resolveOnly: selected });
  assert.ok(owner.stats.astReused > 0);
  assert.equal(owner.stats.apisCreated, 2);

  const fresh = await buildFactsMapsInParallel(
    f.snapshots(),
    undefined,
    { jobs: 1, executor: "threads" },
  );

  assert.deepEqual(edited, fresh);

  fs.writeFileSync(
    path.join(f.roots[1]!.path, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        noLib: true,
        types: [],
        target: "ES5",
        module: "ESNext",
        moduleResolution: "Bundler",
      },
      include: ["*.ts"],
    }),
  );

  await f.run(owner, { seedFacts: edited, resolveOnly: selected });
  assert.ok(owner.stats.invalidations >= 1);
  assert.equal(owner.stats.apisCreated, 3);
  assert.ok(owner.stats.peakReservedBytes <= MEMORY);
}

function initialOwner(f: ReturnType<typeof fixture>, owner: WarmSemanticPool) {
  const firstStats = owner.stats;
  assert.equal(firstStats.workers, 2);
  assert.equal(firstStats.apisCreated, 2);
  const secondKey = projectOwner(f.snapshots(), "second");

  const secondOwner = firstStats.owners.find(
    (slot) => slot.root === secondKey,
  )!;

  assert.ok(secondOwner);

  return { secondKey, secondOwner };
}
