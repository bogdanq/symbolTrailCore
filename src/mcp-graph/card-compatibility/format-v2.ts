/** Явные эталоны согласованного формата не заменяют исходные frozen-ответы. */
import assert from "node:assert/strict";
import { z } from "zod";
import {
  baselineSchema,
  mapsDigest,
  readBaseline,
  requestSchema,
  sqlBaselineSchema,
} from "./baseline.ts";
import { SCENARIOS } from "./scenarios.ts";
import type { Transcript } from "./transcript.ts";

export const FORMAT_V2_SCENARIOS = [
  "callers-symbol",
  "callers-subset",
  "callees-selection-pages",
  "map-all",
  "review-diff",
  "review-scope",
  "callers-batch",
] as const;

export const FORMAT_V3_SCENARIOS = [
  "callers-symbol",
  "callers-library",
  "callers-library-all",
  "callers-subset",
  "callees-symbol",
  "callees-binding",
  "callees-selection-pages",
  "callees-content-pages",
  "find-points",
  "find-callers",
  "find-annotated",
  "find-sha",
  "find-occurrence",
  "shape-selection-pages",
  "shape-exact",
  "cycles-files",
  "map-section-pages",
  "map-all",
  "review-diff",
  "review-scope",
  "batch-content-pages",
  "callers-batch",
  "find-batch",
  "shape-batch",
  "cycles-batch",
] as const;

export const FORMAT_V4_SCENARIOS = SCENARIOS.filter(
  (scenario) =>
    scenario.tool !== "dead" &&
    !scenario.name.includes("validation") &&
    !scenario.name.includes("invalid") &&
    !scenario.name.includes("review-no-diff") &&
    !scenario.name.includes("review-missing"),
).map((scenario) => scenario.name);

const formatSchema = z.strictObject({
  format: z.enum([
    "grouped-file-ranges-v2",
    "explicit-repo-file-context-v3",
    "compact-cards-v4",
  ]),
  mapsDigest: sqlBaselineSchema.shape.mapsDigest,
  provenance: z.strictObject({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    change: z.string().min(1),
  }),
  maps: baselineSchema.shape.transcripts,
  sql: z.strictObject({
    sameAsMaps: z.array(z.string()),
    transcripts: baselineSchema.shape.transcripts,
  }),
});

function readFormatOverrides(
  backend: "maps" | "SQLite",
  filename: string,
  scenarios: readonly string[],
): Map<string, Transcript> {
  const format = formatSchema.parse(readBaseline(filename));

  assert.equal(format.mapsDigest, mapsDigest());

  assert.deepEqual(
    format.maps.map((entry) => entry.name).sort(),
    [...scenarios].sort(),
    "Only explicitly approved scenarios may override frozen responses",
  );

  assert.deepEqual(
    [
      ...format.sql.sameAsMaps,
      ...format.sql.transcripts.map((entry) => entry.name),
    ].sort(),
    [...scenarios].sort(),
    "Every format override must retain its SQL parity or exact SQL transcript",
  );

  const maps = new Map(format.maps.map((entry) => [entry.name, entry]));

  for (const transcript of [...format.maps, ...format.sql.transcripts]) {
    const scenario = SCENARIOS.find((entry) => entry.name === transcript.name);

    assert.ok(scenario, transcript.name);

    assert.deepEqual(requestSchema.parse(transcript.exchanges[0]), {
      tool: scenario.tool,
      args: scenario.args,
    });
  }

  if (backend === "maps") return maps;

  return new Map([
    ...format.sql.sameAsMaps.map((name) => {
      const transcript = maps.get(name);

      assert.ok(transcript, `Missing maps format override: ${name}`);

      return [name, transcript] as const;
    }),
    ...format.sql.transcripts.map((entry) => [entry.name, entry] as const),
  ]);
}

export function formatOverrides(
  backend: "maps" | "SQLite",
): Map<string, Transcript> {
  return new Map([
    ...readFormatOverrides(
      backend,
      "expected-format-v2.json",
      FORMAT_V2_SCENARIOS,
    ),
    ...readFormatOverrides(
      backend,
      "expected-format-v3.json",
      FORMAT_V3_SCENARIOS,
    ),
    ...readFormatOverrides(
      backend,
      "expected-format-v4.json",
      FORMAT_V4_SCENARIOS,
    ),
  ]);
}
