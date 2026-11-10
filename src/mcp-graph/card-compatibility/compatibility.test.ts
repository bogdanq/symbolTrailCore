/** Старые raw-ответы и старые курсоры проверяются без переснятия эталонов. */
import assert from "node:assert/strict";
import { it } from "node:test";
import type { z } from "zod";
import { cardCache } from "../cache/card-cache.ts";
import { runCardTool } from "../dispatch.ts";
import type { LoadedIndex } from "../types.ts";
import {
  baselineSchema,
  mapsDigest,
  readBaseline,
  requestSchema,
  sqlBaselineSchema,
} from "./baseline.ts";
import { withFixture } from "./fixture.ts";
import { SCENARIOS } from "./scenarios.ts";
import { withSql } from "./sql.ts";
import { pages } from "./transcript.ts";

type Transcripts = z.infer<typeof baselineSchema>["transcripts"];

function checkCoverage(transcripts: Transcripts): void {
  const byName = new Map(
    transcripts.map((entry) => [entry.name, entry.exchanges]),
  );

  const text = (name: string) =>
    byName
      .get(name)!
      .map((entry) => entry.response)
      .join("\n");

  assert.match(
    text("callers-symbol"),
    /fanIn [1-9]\d* · fanOut 1 · testCall 2/,
  );

  assert.match(text("callers-symbol"), /source long\.js:1-3/);
  assert.match(text("find-callers"), /^unused  area\/api\.js:/);
  assert.match(text("dead-no-uses"), /repo alpha  dead/);
  assert.match(text("dead-catalog-pages"), /shown 80 · remaining [1-9]/);
  assert.match(text("review-diff"), /source long\.js:1-3/);
  assert.match(text("review-diff"), /context omitted .*reasons unavailable/);
  assert.match(text("callees-content-pages"), /SOURCE_END/);
  assert.equal(byName.get("map-section-pages")!.length, 5);

  for (const name of [
    "callers-symbol",
    "callees-selection-pages",
    "callees-content-pages",
    "find-points",
    "shape-selection-pages",
    "dead-catalog-pages",
    "review-diff",
    "batch-content-pages",
  ]) {
    assert.ok(
      byName.get(name)!.length > 1,
      `${name} must exercise continuations`,
    );
  }

  const queries = transcripts
    .flatMap((entry) => entry.exchanges)
    .flatMap((entry) => entry.args.queries as Record<string, unknown>[]);

  assert.ok(
    queries.some(
      (query) =>
        typeof query.more === "string" && query.more.startsWith("page:2."),
    ),
  );

  assert.ok(
    queries.some(
      (query) =>
        typeof query.more === "string" && query.more.startsWith("page:3."),
    ),
  );
}

async function replay(
  index: LoadedIndex,
  transcripts: Transcripts,
  backend: string,
): Promise<void> {
  cardCache.clear();

  for (const mode of ["cold", "warm", "reset"]) {
    const before = cardCache.stats().hits;

    for (const [position, transcript] of transcripts.entries()) {
      const scenario = SCENARIOS[position]!;

      assert.deepEqual(requestSchema.parse(transcript.exchanges[0]), {
        tool: scenario.tool,
        args: scenario.args,
      });

      const requested = new Set(
        transcript.exchanges
          .slice(1)
          .map((entry) => JSON.stringify(requestSchema.parse(entry))),
      );

      for (const [step, expected] of transcript.exchanges.entries()) {
        if (mode === "reset") cardCache.clear();

        const actual = await runCardTool(
          index,
          expected.tool,
          expected.args,
        );

        assert.equal(
          actual,
          expected.response,
          `${backend}/${mode}/${transcript.name}, raw exchange ${step}`,
        );

        for (const page of pages(actual)) {
          assert.ok(
            requested.has(JSON.stringify(page)),
            `Unrecorded page branch: ${transcript.name}`,
          );
        }

        if (expected.parent !== undefined) {
          assert.ok(
            expected.parent < step,
            `${transcript.name}: invalid parent`,
          );

          assert.ok(
            pages(transcript.exchanges[expected.parent]!.response).some(
              (page) =>
                JSON.stringify(page) ===
                JSON.stringify(requestSchema.parse(expected)),
            ),
          );
        }
      }
    }

    if (mode === "warm")
      assert.ok(
        cardCache.stats().hits > before,
        `${backend}: warm replay must read cached results`,
      );
  }
}

it("preserves frozen maps raw responses with warm cache and after every cache reset", async () => {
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

it("preserves frozen SQLite responses and stored SQL differences in all cache modes", async () => {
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
