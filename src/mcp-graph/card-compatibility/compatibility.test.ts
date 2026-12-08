/** Frozen-ответы и явные изменения формата проверяются точными транскриптами. */
import assert from "node:assert/strict";
import { it } from "node:test";
import { runCardTool } from "../dispatch.ts";
import {
  baselineSchema,
  mapsDigest,
  readBaseline,
  sqlBaselineSchema,
} from "./baseline.ts";
import { checkCoverage } from "./coverage.ts";
import { assertContentRestart, CURSOR_PREFIX } from "./cursors.ts";
import { withFixture } from "./fixture.ts";
import {
  FORMAT_V2_SCENARIOS,
  FORMAT_V3_SCENARIOS,
  FORMAT_V4_SCENARIOS,
} from "./format-v2.ts";
import { replay } from "./replay.ts";
import { retiredRelationTool, SCENARIOS } from "./scenarios.ts";
import { withSql } from "./sql.ts";
import { collect } from "./transcript.ts";

it("preserves frozen maps responses and explicit format overrides in all cache modes", async () => {
  const frozen = baselineSchema.parse(readBaseline("baseline.json"));

  assert.deepEqual(
    frozen.transcripts.map((entry) => entry.name),
    SCENARIOS.map((entry) => entry.name),
  );

  checkCoverage(frozen.transcripts);

  await withFixture((index) =>
    replay(
      index,
      frozen.transcripts,
      "maps",
    ),
  );
});

it("preserves frozen SQLite responses and explicit format overrides in all cache modes", async () => {
  const maps = baselineSchema.parse(readBaseline("baseline.json"));
  const sql = sqlBaselineSchema.parse(readBaseline("baseline-sql.json"));

  assert.equal(sql.mapsDigest, mapsDigest());
  assert.equal(sql.implementationDigest, maps.implementationDigest);

  const overrides = new Map(
    sql.transcripts.map((entry) => [entry.name, entry]),
  );

  const names = [...sql.sameAsMaps, ...overrides.keys()].sort();

  assert.deepEqual(names, SCENARIOS.map((entry) => entry.name).sort());

  const transcripts = maps.transcripts.map(
    (entry) => overrides.get(entry.name) ?? entry,
  );

  await withFixture((index) =>
    withSql(index, (stored) =>
      replay(
        stored,
        transcripts,
        "SQLite",
      ),
    ),
  );
});

it("restarts frozen content cursors after explicit format changes on maps and SQLite", async () => {
  const frozen = baselineSchema.parse(readBaseline("baseline.json"));

  const updated = new Set<string>([
    ...FORMAT_V2_SCENARIOS,
    ...FORMAT_V3_SCENARIOS,
    ...FORMAT_V4_SCENARIOS,
  ]);

  await withFixture((maps) =>
    withSql(maps, async (sql) => {
      for (const index of [maps, sql]) {
        for (const transcript of frozen.transcripts) {
          if (!updated.has(transcript.name)) continue;

          if (retiredRelationTool(transcript.exchanges[0]?.tool ?? ""))
            continue;

          await assertContentRestart(index, transcript);

          await assertContentRestart(
            index,
            transcript,
            CURSOR_PREFIX.address,
          );
        }
      }
    }),
  );
});

it("rejects legacy dead selectors on maps and SQLite", async () => {
  await withFixture((maps) =>
    withSql(maps, async (sql) => {
      for (const graph of [maps, sql]) {
        for (const query of [
          {},
          { file: "orphan.js", repo: "alpha" },
          { src: "orphan.js", symbol: "orphan0", repo: "alpha" },
        ]) {
          const rejected = await runCardTool(
            graph,
            "dead",
            { queries: [query] },
          );

          assert.match(rejected, /^invalid-input:/);
        }
      }
    }),
  );
});

it("preserves every dead src page on maps and SQLite", async () => {
  await withFixture((maps) =>
    withSql(maps, async (sql) => {
      const scenario = {
        name: "dead-src-pages",
        tool: "dead",
        args: { queries: [{ src: "orphan.js", repo: "alpha" }] },
      };

      const expected = await collect(
        maps,
        runCardTool,
        scenario,
      );

      const actual = await collect(
        sql,
        runCardTool,
        scenario,
      );

      assert.deepEqual(actual, expected);
      assert.ok(expected.exchanges.length > 1);

      const first = expected.exchanges[0];

      assert.ok(first, "Missing first dead page");
      assert.match(first.response, /selection\b 0\+80\/171 partial/m);
      assert.match(first.response, /kinds file=1 export=85 import=0 decl=85/);

      const complete = expected.exchanges
        .map((entry) => entry.response)
        .join("\n");

      assert.equal(new Set(complete.match(/\borphan\d+\b/g)).size, 85);
      assert.equal(complete.match(/\borphan\d+ no-usages/g)?.length, 85);
      assert.equal(complete.match(/\borphan\d+ unused-export/g)?.length, 85);
    }),
  );
});

it("preserves empty and missing dead src selections on maps and SQLite", async () => {
  await withFixture((maps) =>
    withSql(maps, async (sql) => {
      for (const query of [
        { src: "neighbor0", repo: "alpha" },
        { src: "missing", repo: "alpha" },
        { src: "orphan.js", repo: "missing" },
      ]) {
        const before = await runCardTool(
          maps,
          "dead",
          { queries: [query] },
        );

        const stored = await runCardTool(
          sql,
          "dead",
          { queries: [query] },
        );

        assert.equal(stored, before);

        if (query.src === "neighbor0")
          assert.match(before, /kinds file=1 export=0 import=0 decl=0/);

        else assert.match(before, /не найден/);
      }
    }),
  );
});
