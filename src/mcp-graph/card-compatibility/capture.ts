/** Эталоны снимаются только явно и только отдельной замороженной реализацией. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {
  baselinePath,
  baselineSchema,
  mapsDigest,
  readBaseline,
} from "./baseline.ts";
import { withFixture } from "./fixture.ts";
import { SCENARIOS } from "./scenarios.ts";
import { withSql } from "./sql.ts";
import { collect, type Runner, type Transcript } from "./transcript.ts";

function frozenRepository(): string {
  const flag = process.argv.indexOf("--baseline");

  assert.ok(
    flag >= 0 && process.argv[flag + 1],
    "Explicit --baseline <frozen-repository> is required",
  );

  const baseline = realpathSync(resolve(process.argv[flag + 1]!));

  const current = realpathSync(resolve("."));

  assert.notEqual(
    baseline,
    current,
    "Capturing the current implementation is forbidden",
  );

  return baseline;
}

async function frozenImplementation(baseline: string) {
  const root = join(baseline, "src/mcp-graph");

  const files = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .sort();

  const digest = createHash("sha256");

  for (const file of files)
    digest
      .update(file)
      .update("\0")
      .update(readFileSync(join(root, file)));

  const module: unknown = await import(
    pathToFileURL(join(root, "dispatch.ts")).href
  );

  assert.ok(
    module &&
      typeof module === "object" &&
      "runCardTool" in module &&
      typeof module.runCardTool === "function",
  );

  return {
    run: module.runCardTool as Runner,
    implementationDigest: digest.digest("hex"),
  };
}

function captureTranscripts(run: Runner, sql: boolean): Promise<Transcript[]> {
  const capture = async (index: Parameters<Runner>[0]) => {
    const result = [];

    for (const scenario of SCENARIOS)
      result.push(
        await collect(
          index,
          run,
          scenario,
        ),
      );

    return result;
  };

  return withFixture((index) =>
    sql ? withSql(index, capture) : capture(index),
  );
}

function writeSqlBaseline(
  transcripts: Transcript[],
  implementationDigest: string,
): void {
  const maps = baselineSchema.parse(readBaseline("baseline.json"));
  const sameAsMaps: string[] = [];

  const changed = transcripts.filter((transcript, position) => {
    const identical = isDeepStrictEqual(transcript, maps.transcripts[position]);

    if (identical) sameAsMaps.push(transcript.name);

    return !identical;
  });

  assert.equal(
    implementationDigest,
    maps.implementationDigest,
    "SQL must use the original frozen implementation",
  );

  writeFileSync(
    baselinePath("baseline-sql.json"),
    JSON.stringify(
      {
        protocol: 1,
        implementationDigest,
        mapsDigest: mapsDigest(),
        sameAsMaps,
        transcripts: changed,
      },
      null,
      2,
    ) + "\n",
  );

  process.stdout.write(
    `Captured frozen SQL: ${sameAsMaps.length} identical scenarios, ${changed.length} separate SQL transcripts\n`,
  );
}

async function main(): Promise<void> {
  const { run, implementationDigest } =
    await frozenImplementation(frozenRepository());

  const sql = process.argv.includes("--sql");
  const transcripts = await captureTranscripts(run, sql);

  if (sql) {
    writeSqlBaseline(transcripts, implementationDigest);

    return;
  }

  const output = baselinePath("baseline.json");

  writeFileSync(
    output,
    JSON.stringify(
      { protocol: 1, implementationDigest, transcripts },
      null,
      2,
    ) + "\n",
  );

  process.stdout.write(
    `Captured ${transcripts.length} scenarios from frozen dispatch\n`,
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
