/** Проверка параметров CLI и последовательность комбинаций сценариев. */
import * as path from "node:path";
import { z } from "zod";

const caseSchema = z.strictObject({
  layer: z.enum(["delivery", "public"]),
  shape: z.enum(["long-line", "multiline"]),
  sizeKiB: z.number().int().positive(),
  batchSize: z.union([z.literal(1), z.literal(8)]),
});

export const workerSchema = z.strictObject({
  spec: caseSchema,
  repeats: z.number().int().positive(),
  maxPages: z.number().int().positive(),
  maxRssBytes: z.number().int().positive(),
  instrument: z.boolean(),
  output: z.string(),
});

export type WorkerInput = z.infer<typeof workerSchema>;

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);

  if (index < 0) return fallback;

  const value = process.argv[index + 1];

  if (!value || value.startsWith("--")) throw new Error(`Нет значения ${name}`);

  return value;
}

function positiveInteger(value: string): number {
  return z.coerce.number().int().positive().parse(value);
}

export type ProfileCase = z.infer<typeof caseSchema>;

export function caseName(spec: ProfileCase): string {
  return `${spec.layer}-${spec.shape}-${spec.sizeKiB}KiB-batch${spec.batchSize}`;
}

export function profileOptions() {
  const output = path.resolve(
    option("--output", "/private/tmp/card-delivery-profile"),
  );

  const sizes = option("--sizes", "64,256,1024")
    .split(",")
    .map(positiveInteger);

  const layers = z
    .array(caseSchema.shape.layer)
    .parse(option("--layers", "delivery,public").split(","));

  const shapes = z
    .array(caseSchema.shape.shape)
    .parse(option("--shapes", "long-line,multiline").split(","));

  const batches = option("--batches", "1,8")
    .split(",")
    .map((value) => caseSchema.shape.batchSize.parse(positiveInteger(value)));

  const repeats = positiveInteger(option("--repeats", "3"));
  const maxPages = positiveInteger(option("--max-pages", "16"));

  const maxRssBytes =
    positiveInteger(option("--max-rss-mib", "2048")) * 1024 * 1024;

  const instrument = process.argv.includes("--instrument");

  return {
    output,
    sizes,
    layers,
    shapes,
    batches,
    repeats,
    maxPages,
    maxRssBytes,
    instrument,
  };
}

export function* profileCases(
  options: ReturnType<typeof profileOptions>,
): Generator<ProfileCase> {
  for (const layer of options.layers) {
    for (const shape of options.shapes) {
      for (const sizeKiB of options.sizes) {
        for (const batchSize of options.batches) {
          yield { layer, shape, sizeKiB, batchSize };
        }
      }
    }
  }
}
