/** Общая очередь выбирает исполнителя; каждый исполнитель закрывает свой контекст. */
import type { BuildFactsMapsOptions } from "../../fact-graph/builder/prepare.ts";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import {
  semanticExecutor,
  semanticSchedule,
  type SemanticResolveOptions,
} from "./scheduling.ts";
import { createSemanticQueue } from "./job-queue.ts";
import { createPoolProgress } from "./pool-progress.ts";
import { runForked } from "./pool/forked.ts";
import { runInline } from "./pool/inline.ts";
import { runThreaded } from "./pool/threaded.ts";
import { acquireSharedContext, hasSourceProvider } from "./source-provider.ts";
import type { PoolExecution } from "./pool/types.ts";
import type { SemanticTask } from "./task.ts";
import { warmSemanticPool } from "./pool/warm-scope.ts";
import type { ResolveProfile } from "./profile.ts";
import type { SemanticContext, SemanticResult } from "./protocol.ts";
import { planSemanticProjects } from "./project-plan.ts";
import { sharedByteLength } from "../../ts-runtime/shared-files.ts";

type WorkerInput = {
  context: SemanticContext;
  jobs: readonly SemanticTask[];
  count: number;
  options: SemanticResolveOptions;
  onTypes?: BuildFactsMapsOptions["onTypes"];
  profile?: ResolveProfile;
  sourceSnapshots: readonly RootSnapshot[];
  execution: Pick<PoolExecution, "materialize" | "accept" | "flow">;
};

function prepareTask(input: WorkerInput): PoolExecution {
  let { context, jobs } = input;
  const { options, profile, sourceSnapshots } = input;

  const planned = planSemanticProjects(
    context,
    sourceSnapshots,
    jobs,
  );

  context = planned.context;
  jobs = planned.jobs;
  const schedule = semanticSchedule(options.schedule);

  const sessionWorkOverride =
    process.env.FILEGRAPH_TSC_FILES_PER_SESSION?.trim();

  const queue = createSemanticQueue(
    jobs,
    input.count,
    schedule,
    options.filesPerSession ??
      (sessionWorkOverride ? Number(sessionWorkOverride) : undefined),
  );

  const progress = createPoolProgress(
    jobs,
    input.onTypes,
    profile,
  );

  if (profile) {
    profile.workerCount = queue.workerCount;
    profile.schedule = schedule;

    if (schedule === "affinity")
      profile.filesPerSession = queue.filesPerSession;
  }

  return { context, jobs, queue, progress, profile, ...input.execution };
}

async function executeWorkers(
  input: WorkerInput,
): Promise<Map<number, SemanticResult>> {
  const { options, profile, sourceSnapshots } = input;
  const planningStarted = profile ? performance.now() : 0;
  const task = prepareTask(input);

  if (profile) profile.projectPlanningMs = performance.now() - planningStarted;

  if (task.queue.workerCount === 0) return new Map();

  const executor = options.workerURL
    ? "processes"
    : semanticExecutor(options.executor);

  // Главный поток команды должен принимать события watch и отмену даже при jobs=1.
  const inline =
    task.queue.workerCount === 1 &&
    !options.workerURL &&
    !hasSourceProvider() &&
    !warmSemanticPool();

  const sourcesStarted = profile ? performance.now() : 0;

  if (executor === "threads" && (!inline || hasSourceProvider())) {
    task.context = await acquireSharedContext(task.context, sourceSnapshots);
  }

  if (profile && task.context.sharedFiles) {
    profile.sharedFileCount = task.context.sharedFiles.files.length;
    profile.sharedSourceBytes = sharedByteLength(task.context.sharedFiles);
    profile.sharedSourceDigest = task.context.sharedFiles.digest;
  }

  if (profile) profile.sharedSourcesMs = performance.now() - sourcesStarted;

  if (inline) {
    if (profile) profile.executor = "inline";

    return runInline(task);
  }

  if (profile) profile.executor = executor;

  if (executor === "processes") {
    if (task.context.sharedFiles)
      throw new Error("Shared source buffers require semantic thread workers");

    return runForked(task, options.workerURL);
  }

  return runThreaded(task);
}

export async function runWorkers(
  context: SemanticContext,
  jobs: readonly SemanticTask[],
  count: number,
  options: SemanticResolveOptions,
  onTypes?: BuildFactsMapsOptions["onTypes"],
  profile?: ResolveProfile,
  sourceSnapshots: readonly RootSnapshot[] = context.snapshots,
  execution: Pick<PoolExecution, "materialize" | "accept" | "flow"> = {},
): Promise<Map<number, SemanticResult>> {
  return executeWorkers({
    context,
    jobs,
    count,
    options,
    onTypes,
    profile,
    sourceSnapshots,
    execution,
  });
}
