import { fileKey } from "../../ts-runtime/file-key.ts";
import type { SharedSourcePlan } from "../../ts-runtime/shared-files.ts";
import { preparePersistentTscRun } from "../../fact-graph/semantic/persistent-session.ts";
import type { runIndex } from "../pipeline/index.ts";
import type { WarmSemanticPool } from "../resolve/pool/warm-pool.ts";
import type { IndexInputSnapshot } from "./fingerprint.ts";
import { publishMembership } from "./membership.ts";
import type { SourceRegistry } from "./sources.ts";
import type { IndexExecution, IndexRequest } from "./types.ts";

export type ExecutionContext = {
  request: IndexRequest;
  signal: AbortSignal;
  emit: Parameters<IndexExecution>[2];
  inputs: IndexInputSnapshot;
  sources: SourceRegistry;
  warm: WarmSemanticPool;
  pipeline: typeof runIndex;
};

export async function captureExecutionSources(
  context: ExecutionContext,
  plan: SharedSourcePlan,
) {
  const { signal, warm, inputs, sources } = context;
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

  return snapshot;
}

export async function executeCapturedRequest(
  context: ExecutionContext,
): Promise<void> {
  const { request, signal, pipeline } = context;

  if (request.options.publicationOnly) {
    signal.throwIfAborted();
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
    },
  );
}
