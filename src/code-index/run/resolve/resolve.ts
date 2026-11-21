/** Файловый семантический этап: общая очередь и публикация только полного результата. */
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import {
  prepareFactsMaps,
  type BuildFactsMapsOptions,
} from "../../fact-graph/builder/prepare.ts";
import { semanticJobs, type SemanticResolveOptions } from "./scheduling.ts";
import { contextOf, describeJobs } from "./jobs.ts";
import { PayloadWindow } from "./payload-window.ts";
import { createResultFold } from "./result-fold.ts";
import { runWorkers } from "./worker-pool.ts";
import { createResolveProfile, writeResolveProfile } from "./profile.ts";
import type { SemanticReadContext } from "./protocol.ts";

export type { SemanticResolveOptions } from "./scheduling.ts";

export async function buildFactsMapsInParallel(
  snapshots: RootSnapshot[],
  options?: BuildFactsMapsOptions & { context?: SemanticReadContext },
  scheduling: SemanticResolveOptions = {},
): Promise<Record<string, FactsMap>> {
  const profile = createResolveProfile();
  const started = performance.now();
  const prepared = prepareFactsMaps(snapshots, options);
  const factsPrepared = performance.now();

  const requestedJobs = semanticJobs(scheduling.jobs);

  const work = describeJobs(snapshots, prepared);
  const { jobs } = work;

  const jobsPrepared = performance.now();

  if (profile) {
    profile.prepareFactsMs = factsPrepared - started;
    profile.prepareJobsMs = jobsPrepared - factsPrepared;
    profile.jobCount = jobs.length;
  }

  if (jobs.length === 0) {
    writeResolveProfile(profile, started);

    return prepared.catalog;
  }

  const context = contextOf(
    snapshots,
    prepared.catalog,
    options?.context,
  );

  if (profile) profile.contextBuildMs = performance.now() - jobsPrepared;

  const folded = createResultFold(prepared.catalog, jobs);
  const flow = new PayloadWindow();

  await runWorkers(
    context,
    jobs,
    Math.min(jobs.length, requestedJobs),
    scheduling,
    options?.onTypes,
    profile,
    snapshots,
    {
      materialize: work.materialize,
      flow,
      accept(job, result) {
        const mergeStarted = profile ? performance.now() : 0;
        folded.accept(job, result);

        if (profile) profile.mergeMs += performance.now() - mergeStarted;
      },
    },
  );

  const mergeStarted = performance.now();

  folded.finish();

  if (profile) {
    profile.mergeMs += performance.now() - mergeStarted;
    profile.payloadWindow = flow.stats();
  }

  writeResolveProfile(profile, started);

  return prepared.catalog;
}
