import assert from "node:assert/strict";
import { it } from "node:test";
import { runParseStage } from "../src/code-index/run/pipeline/stages/parse.ts";
import { runResolveStage } from "../src/code-index/run/pipeline/stages/resolve.ts";
import { IndexProgress } from "../src/code-index/run/storage/index-progress.ts";
import {
  fixture,
  storedFacts,
  assertPropertyBinding,
} from "./index-resolve-context/fixture.ts";

for (const extension of ["js", "ts"]) {
  for (const jobs of [1, 2]) {
    it(`разрешает только изменённый файл и сохраняет внешний контекст (${extension}, jobs=${jobs})`, async (test) => {
      const input = fixture(
        test,
        extension,
        jobs,
      );

      await input.build();
      const before = storedFacts(input.database());
      input.change();
      const progress = new IndexProgress({ isTTY: false, write() {} });

      const parsed = await runParseStage(
        input.roots,
        progress,
        input.database(),
        false,
        false,
      );

      const resolved = await runResolveStage(
        parsed.index,
        progress,
        input.database(),
      );

      const facts = resolved.factsByRepo.app;
      assert.ok(facts);
      assert.deepEqual(Object.keys(facts), [input.entry]);
      assertPropertyBinding(facts, input.entry);
      const report = await input.build();
      const incremental = storedFacts(input.database());
      const mutator = storedFacts(input.database(), "mutator");

      const totalFacts = [
        ...Object.values(incremental),
        ...Object.values(mutator),
      ].reduce((sum, group) => sum + group.facts.length, 0);

      assert.ok(report.includes(`🔍 facts ${totalFacts}\n`));

      for (const [id, group] of Object.entries(before)) {
        if (id !== input.entry) assert.deepEqual(incremental[id], group);
      }

      await input.build("fresh");
      assert.deepEqual(incremental, storedFacts(input.database("fresh")));
    });
  }
}

it("при обновлении одной истории читает только нужные объявления", async (test) => {
  const input = fixture(
    test,
    "ts",
    1,
  );

  await input.build();
  const progress = new IndexProgress({ isTTY: false, write() {} });

  const parsed = await runParseStage(
    input.roots,
    progress,
    input.database(),
    false,
    false,
  );

  parsed.index.quiet.app = false;

  parsed.index.plans.app = {
    files: [],
    edges: [],
    exports: [],
    blame: ["stable.ts"],
  };

  const resolved = await runResolveStage(
    parsed.index,
    progress,
    input.database(),
  );

  assert.deepEqual(resolved.factsByRepo.app, {});
  assert.equal(resolved.resolveFileCounts.app, 0);

  assert.deepEqual(Object.keys(resolved.contextDeclarations?.app ?? {}), [
    "stable.ts",
  ]);
});
