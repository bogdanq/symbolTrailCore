/** Формат неизменяемых эталонов; SQL хранит только отличия от полного maps-эталона. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

export const requestSchema = z.object({
  tool: z.string(),
  args: z.record(z.string(), z.unknown()),
});

const exchange = requestSchema.extend({
  response: z.string(),
  parent: z.number().int().nonnegative().optional(),
});

const transcript = z.strictObject({
  name: z.string(),
  exchanges: z.array(exchange),
});

const digest = z.string().regex(/^[a-f0-9]{64}$/);

export const baselineSchema = z.strictObject({
  protocol: z.literal(1),
  implementationDigest: digest,
  transcripts: z.array(transcript),
});

export const sqlBaselineSchema = z.strictObject({
  protocol: z.literal(1),
  implementationDigest: digest,
  mapsDigest: digest,
  sameAsMaps: z.array(z.string()),
  transcripts: z.array(transcript),
});

export function readBaseline(filename: string): unknown {
  return JSON.parse(readFileSync(baselinePath(filename), "utf8")) as unknown;
}

export function baselinePath(filename: string): string {
  return resolve("src/mcp-graph/card-compatibility", filename);
}

export function mapsDigest(): string {
  return createHash("sha256")
    .update(readFileSync(baselinePath("baseline.json")))
    .digest("hex");
}
