import assert from "node:assert/strict";
import { it } from "node:test";
import { parseMcpCall } from "../../../cli/parse-call.ts";
import { runCardTool } from "../../../dispatch.ts";
import { resolvePointsQuery } from "../../search/resolve.ts";
import { setCardLimits } from "../shared/limits.ts";
import {
  SECOND_SHA,
  SHARED_SHA,
  withHistoryIndexes,
} from "./tests/history-fixture.ts";

it("find issue and sha search all repositories, preserving scoped hits and global cursors in maps and SQLite", async () => {
  await withHistoryIndexes(async (index) => {
    for (const selector of [{ issue: "GRAPH-12" }, { sha: SHARED_SHA }]) {
      const result = await resolvePointsQuery(index, selector);

      assert.equal(result.why, undefined);
      assert.equal(result.count, 4);

      assert.deepEqual(
        result.hits.map((hit) => [hit.repo, hit.file, hit.name]),
        [
          ["one", "a.js", "foo"],
          ["one", "b.js", "bar"],
          ["two", "a.js", "foo"],
          ["two", "b.js", "bar"],
        ],
      );

      const scoped = await resolvePointsQuery(index, {
        ...selector,
        repo: "two",
      });

      assert.equal(scoped.count, 2);
      assert.ok(scoped.hits.every((hit) => hit.repo === "two"));

      const filtered = await resolvePointsQuery(index, {
        ...selector,
        file: "a.js",
      });

      assert.equal(filtered.count, 2);
      assert.ok(filtered.hits.every((hit) => hit.file === "a.js"));

      const first = await resolvePointsQuery(index, { ...selector, limit: 2 });

      assert.equal(first.cursor, 2);
      assert.equal(first.truncated, true);

      const rest = await resolvePointsQuery(index, {
        ...selector,
        limit: 2,
        cursor: first.cursor,
      });

      assert.deepEqual([...first.hits, ...rest.hits], result.hits);
      assert.equal(rest.cursor, undefined);

      const empty = await resolvePointsQuery(index, {
        ...selector,
        repo: "first",
      });

      assert.deepEqual(empty.hits, []);
      assert.equal(empty.why?.reason, "no-issue");

      const missingRepo = await resolvePointsQuery(index, {
        ...selector,
        repo: "missing",
      });

      assert.deepEqual(missingRepo.hits, []);
      assert.equal(missingRepo.why?.reason, "no-issue");
    }
  });
});

it("history selectors trim whitespace and keep issue precedence without falling back to name search", async () => {
  await withHistoryIndexes(async (index) => {
    const issue = await resolvePointsQuery(index, { issue: "GRAPH-20" });

    for (const selector of [
      { issue: " GRAPH-20 ", sha: SHARED_SHA, name: "bar" },
      { sha: ` ${SECOND_SHA} ` },
    ]) {
      assert.deepEqual(await resolvePointsQuery(index, selector), issue);
    }

    const missing = await resolvePointsQuery(index, {
      issue: "GRAPH-999",
      sha: SHARED_SHA,
      name: "foo",
    });

    assert.deepEqual(missing.hits, []);
    assert.equal(missing.why?.reason, "no-issue");
  });
});

it("find cards retain metadata from later repositories and distinguish shared issue titles", async () => {
  await withHistoryIndexes(async (index) => {
    for (const [selector, banner] of [
      [{ issue: "GRAPH-20" }, "GRAPH-20 second task"],
      [{ sha: SECOND_SHA }, "second author 2026-10-25 second commit"],
    ] as const) {
      const text = await runCardTool(
        index,
        "find",
        { queries: [selector] },
      );

      assert.match(text, /^points=1 files=1/m);
      assert.ok(text.includes(banner), text);
      assert.match(text, /^repo two$/m);
    }

    const shared = await runCardTool(
      index,
      "find",
      {
        queries: [{ issue: "GRAPH-12", raw: true }],
      },
    );

    assert.match(shared, /^points=4 files=4/m);
    assert.match(shared, /^repo one\n GRAPH-12 one task$/m);
    assert.match(shared, /^repo two\n GRAPH-12 two task$/m);
    assert.doesNotMatch(shared, /^ +.*\brepo (?:one|two)\b/m);

    setCardLimits(index, { FIND_LIST: 2 });

    const first = await runCardTool(
      index,
      "find",
      {
        queries: [{ sha: SHARED_SHA, raw: true }],
      },
    );

    assert.match(first, /selection\b 0\+2\/4 partial/m);
    assert.match(first, /one author/);
    assert.doesNotMatch(first, /two author/);

    const page = first.split("\n").find((line) => line.startsWith("page "));

    assert.ok(page, first);
    const next = parseMcpCall(page.slice(5));
    assert.ok(!("error" in next));

    const rest = await runCardTool(
      index,
      next.tool,
      next.args,
    );

    assert.doesNotMatch(rest, /^selection\b/m);
    assert.match(rest, /two author/);
    assert.doesNotMatch(rest, /one author/);
    assert.match(first + "\n" + rest, /^repo one$/m);
    assert.match(first + "\n" + rest, /^repo two$/m);
    assert.doesNotMatch(rest, /^page /m);

    for (const selector of [{ issue: "GRAPH-999" }, { sha: "c".repeat(40) }]) {
      assert.equal(
        await runCardTool(
          index,
          "find",
          { queries: [selector] },
        ),
        "no-issue",
      );
    }
  });
});
