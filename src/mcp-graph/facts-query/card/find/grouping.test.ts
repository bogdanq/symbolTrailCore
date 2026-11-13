import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../../../dispatch.ts";
import { SHARED_SHA, withHistoryIndexes } from "./tests/history-fixture.ts";

it("find: groups issue and commit metadata with their repository points in maps and SQLite", async () => {
  await withHistoryIndexes(async (index) => {
    for (const selector of [{ issue: "GRAPH-12" }, { sha: SHARED_SHA }]) {
      const text = await runCardTool(
        index,
        "find",
        { queries: [{ ...selector, raw: true }] },
      );

      assert.match(text, /^points=4 files=4$/m);
      assert.doesNotMatch(text, /^ +.*\brepo (?:one|two)\b/m);

      for (const repo of ["one", "two"]) {
        assert.equal(
          (text.match(new RegExp(`^repo ${repo}$`, "gm")) ?? []).length,
          1,
          text,
        );

        const start = text.indexOf(`\nrepo ${repo}\n`);
        const next = text.indexOf("\nrepo two\n", start + 1);
        const body = text.slice(start, next < 0 ? undefined : next);

        assert.match(
          body,
          selector.issue
            ? new RegExp(`^ GRAPH-12 ${repo} task$`, "m")
            : new RegExp(`^ ${repo} author 2026-10-25 shared commit$`, "m"),
        );

        assert.match(body, /^ a\.js:1 decl foo$/m);
        assert.match(body, /^ b\.js:1 decl bar$/m);
      }
    }
  });
});
