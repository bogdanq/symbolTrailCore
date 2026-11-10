import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { buildFactsMapsInParallel } from "../../resolve.ts";
import { fixture } from "./fixtures.ts";

export async function referenceDirective(test: TestContext) {
  const f = fixture(
    test,
    {
      globals: {
        "ambient.ts":
          "function globalFactory() { return { precise() { return 1; } }; }",
      },
      consumer: {
        "index.ts":
          '/// <reference path="../globals/ambient.ts" />\nexport const result = globalFactory().precise();',
      },
      unrelated: { "index.ts": "export function untouched() {}" },
    },
    false,
  );

  const result = await f.run();

  const call = result.consumer!["index.ts"]!.facts.find(
    (fact) => fact.role === "call" && fact.name === "precise",
  );

  assert.equal(call?.origin?.repo, "globals");
  assert.equal(call?.origin?.file, "ambient.ts");
  assert.ok(call?.origin?.symbol);

  assert.deepEqual(
    result,
    await buildFactsMapsInParallel(
      f.snapshots(),
      undefined,
      { jobs: 1 },
    ),
  );
}
