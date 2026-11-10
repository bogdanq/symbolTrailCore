/** Метаданные методики и запись промежуточных результатов серии. */
import { writeFile } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { profileOptions } from "./config.ts";

export function createReport(options: ReturnType<typeof profileOptions>) {
  const { repeats, maxPages, maxRssBytes, instrument } = options;
  const cpus = os.cpus();

  return {
    status: "running",
    startedAt: new Date().toISOString(),
    environment: {
      node: process.version,
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
      cpu: cpus[0]?.model,
      cpuCount: cpus.length,
      totalMemoryBytes: os.totalmem(),
    },
    method: {
      repeats,
      maxPages,
      maxRssBytes,
      instrumented: instrument,
      batchSelections: "identical queries to the same file",
      cold: "first card call after fixture setup; excludes process startup and indexing",
      warm: "same QuerySource after the cold chain; source read frames are recreated per call",
      rss: "OS lifetime high-water includes module loading, fixture setup and all repetitions",
      heap: "before, after and after explicit GC; not an instantaneous peak",
      scheduling:
        "one event-loop turn between requests; two GC/turn cycles before retained heap snapshots",
      heapProfile:
        "sampled live JS allocations at stop; excludes freed and native allocations",
      fullChain:
        "complete only when complete=true; maxPages caps the observed prefix",
      latency: "instrumented runs must not be compared with timing-only runs",
    },
    results: [] as unknown[],
  };
}

export async function writeReport(
  output: string,
  report: unknown,
): Promise<void> {
  await writeFile(
    path.join(output, "results.json"),
    JSON.stringify(
      report,
      null,
      2,
    ),
  );
}
