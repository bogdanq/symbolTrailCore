/** Один конвейер выполняется внутри команды и использует принадлежащий ей общий кэш. */
import { withOutputSink } from "../../../cli/output.ts";
import { withJobBudget } from "../jobs/pool.ts";
import { runIndex } from "../pipeline/index.ts";
import { withSourceProvider } from "../resolve/source-provider.ts";
import { captureIndexInputs } from "./fingerprint.ts";
import type { SourceRegistry } from "./sources.ts";
import type { IndexExecution, ServiceBudget } from "./types.ts";
import { WarmSemanticPool } from "../resolve/pool/warm-pool.ts";
import { withWarmSemanticPool } from "../resolve/pool/warm-scope.ts";
import { withCapturedSources } from "../input/captured-sources.ts";
import { ParsePoolOwner, withParsePool } from "../parse/pool-owner.ts";
import { assertCommandEnvironment } from "./request-environment.ts";
import { requestJobs } from "./request-jobs.ts";
import { withExecutionCleanup } from "./execution-cleanup.ts";
import {
  captureExecutionSources,
  executeCapturedRequest,
  type ExecutionContext,
} from "./execution-context.ts";
import type { WriteLifecycle } from "../pipeline/write-lifecycle.ts";

function executeInScopes(
  context: ExecutionContext,
  parse: ParsePoolOwner,
  jobs: number,
  owned: { warm: boolean; parse: boolean },
) {
  const { inputs, warm, emit } = context;

  const execute = () =>
    withParsePool(parse, () =>
      withWarmSemanticPool(warm, () =>
        withJobBudget(jobs, () =>
          withOutputSink(
            (chunk) => emit({ type: "output", ...chunk }),
            () =>
              withSourceProvider(
                (plan) => captureExecutionSources(context, plan),
                () => executeCapturedRequest(context),
              ),
          ),
        ),
      ),
    );

  const cleanups = [
    () => warm.finishPass(),
    ...(owned.warm ? [() => warm.close()] : []),
    ...(owned.parse ? [() => parse.close()] : []),
  ];

  return withCapturedSources(
    inputs.files.captureUsed,
    () => withExecutionCleanup(execute, cleanups),
    () => inputs.files.sharedBuffers(),
    inputs.files.has,
  );
}

export function createIndexExecution(
  sources: SourceRegistry,
  budget: ServiceBudget,
  pipeline: typeof runIndex = runIndex,
  warmOwner?: WarmSemanticPool,
  parseOwner?: ParsePoolOwner,
  writeLifecycle?: WriteLifecycle,
): IndexExecution {
  return async (request, signal, emit, verified) => {
    signal.throwIfAborted();
    assertCommandEnvironment(request);
    const jobs = requestJobs(request, budget);

    const inputs =
      verified ??
      (await captureIndexInputs(request, {
        memoryBytes: budget.memoryBytes,
        reuse: (file, hash) => sources.reuse(file, hash),
      }));

    signal.throwIfAborted();
    const parse = parseOwner ?? new ParsePoolOwner(false);

    const warm =
      warmOwner ??
      new WarmSemanticPool({
        ...budget,
        retain: false,
        retainedSources: () => sources.retainedSnapshots(),
        trimSources: () => sources.clear(),
        retainedWorkerBytes: () => parse.bytes,
        trimOtherWorkers: () => parse.trim(),
      });

    const context: ExecutionContext = {
      request,
      signal,
      emit,
      inputs,
      sources,
      warm,
      pipeline: (roots, world, options) =>
        pipeline(
          roots,
          world,
          { ...options, writeLifecycle },
        ),
    };

    await executeInScopes(
      context,
      parse,
      jobs,
      { warm: !warmOwner, parse: !parseOwner },
    );

    if (process.env.FILEGRAPH_PROFILE === "1")
      emit({
        type: "output",
        stream: "stdout",
        text: `profile sources ${JSON.stringify({ baseline: inputs.files.statistics })}\n`,
      });
  };
}
