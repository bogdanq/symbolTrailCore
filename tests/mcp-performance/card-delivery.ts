/** Последовательные замеры доставки в отдельных процессах; профилирование включается отдельно. */
import { mkdir } from "node:fs/promises";
import * as path from "node:path";
import {
  caseName,
  profileCases,
  profileOptions,
  workerSchema,
} from "./config.ts";
import { createReport, writeReport } from "./report.ts";
import { child, worker } from "./worker.ts";

async function main(): Promise<void> {
  const workerIndex = process.argv.indexOf("--worker");

  if (workerIndex >= 0) {
    const input: unknown = JSON.parse(process.argv[workerIndex + 1] ?? "null");

    process.stdout.write(
      JSON.stringify(await worker(workerSchema.parse(input))),
    );

    return;
  }

  const options = profileOptions();

  await mkdir(options.output, { recursive: true });

  const report = createReport(options);

  for (const spec of profileCases(options)) {
    process.stderr.write(`start ${caseName(spec)}\n`);

    report.results.push(
      await child({
        spec,
        repeats: options.repeats,
        maxPages: options.maxPages,
        maxRssBytes: options.maxRssBytes,
        instrument: options.instrument,
        output: options.output,
      }),
    );

    await writeReport(options.output, report);
    process.stderr.write(`done ${caseName(spec)}\n`);
  }

  report.status = "complete";

  await writeReport(options.output, {
    ...report,
    finishedAt: new Date().toISOString(),
  });

  process.stdout.write(`${path.join(options.output, "results.json")}\n`);
}

await main();
