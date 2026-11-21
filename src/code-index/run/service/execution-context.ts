import { fileKey } from "../../ts-runtime/file-key.ts";
import type {
  SharedFiles,
  SharedSourcePlan,
} from "../../ts-runtime/shared-files.ts";
import { preparePersistentTscRun } from "../../fact-graph/semantic/persistent-session.ts";
import type { runIndex } from "../pipeline/index.ts";
import type { WarmSemanticPool } from "../resolve/pool/warm-pool.ts";
import { validateIndexInputs, type IndexInputSnapshot } from "./fingerprint.ts";
import { publishMembership } from "./membership.ts";
import type { SourceRegistry } from "./sources.ts";
import type { IndexExecution, IndexRequest } from "./types.ts";

export type ExecutionContext = {
  request: IndexRequest;
  signal: AbortSignal;
  emit: Parameters<IndexExecution>[2];
  inputs: IndexInputSnapshot;
  captured: Map<string, SharedFiles>;
  sources: SourceRegistry;
  warm: WarmSemanticPool;
  pipeline: typeof runIndex;
};

export async function captureExecutionSources(
  context: ExecutionContext,
  plan: SharedSourcePlan,
) {
  const { signal, warm, inputs, sources, captured } = context;
  signal.throwIfAborted();
  await warm.prepareSources(plan);
  signal.throwIfAborted();

  const versions = new Map(
    plan.versions.map(([file, hash]) => [fileKey(file), hash]),
  );

  const snapshot = sources.get(plan, (file) => {
    const source = inputs.files.readCaptured(file);

    return source && versions.get(fileKey(file)) === source.hash
      ? source
      : undefined;
  });

  warm.captureSources(snapshot);
  captured.set(snapshot.digest, snapshot);

  return snapshot;
}

async function beforePublish(context: ExecutionContext): Promise<void> {
  const { request, inputs, captured, signal, emit } = context;
  signal.throwIfAborted();

  const publication = await validateIndexInputs(
    request,
    inputs,
    captured.values(),
  );

  if (process.env.FILEGRAPH_PROFILE === "1")
    emit({
      type: "output",
      stream: "stdout",
      text: `profile sources ${JSON.stringify({ baseline: inputs.files.statistics, publication })}\n`,
    });

  signal.throwIfAborted();
}

export async function executeCapturedRequest(
  context: ExecutionContext,
): Promise<void> {
  const { request, signal, pipeline } = context;

  if (request.options.publicationOnly) {
    await beforePublish(context);
    publishMembership(request);

    return;
  }

  if (process.env.FILEGRAPH_PERSISTENT_TS === "1") {
    preparePersistentTscRun(
      request.options.changedPaths ?? [],
      request.options.rebuild === true,
    );
  }

  await pipeline(
    request.roots,
    request.world,
    {
      ...request.options,
      cwd: request.cwd,
      signal,
      beforePublish: () => beforePublish(context),
    },
  );
}
