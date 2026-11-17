/** Один оркестратор и файловый кэш принадлежат текущей команде CLI или watch. */
import os from "node:os";
import { IndexCoordinator } from "./coordinator.ts";
import { createIndexExecution } from "./execution.ts";
import { SourceRegistry } from "./sources.ts";
import type { IndexExecution, IndexRequest, ServiceBudget } from "./types.ts";
import { WarmSemanticPool } from "../resolve/pool/warm-pool.ts";
import { ParsePoolOwner } from "../parse/pool-owner.ts";
import { IndexServiceClient, type ClientOptions } from "./client-session.ts";
import type { WriteLifecycle } from "../pipeline/write-lifecycle.ts";

export { createIndexRequest } from "./client-request.ts";

export function createIndexService(
  options: {
    writeLifecycle?: WriteLifecycle;
    budget?: ServiceBudget;
    sources?: SourceRegistry;
    execute?: IndexExecution;
    retainWarm?: boolean;
    idleMs?: number;
  } = {},
) {
  const budget = options.budget ?? {
    jobs: os.availableParallelism(),
    memoryBytes: Math.floor(os.totalmem() / 2),
  };

  const sources =
    options.sources ??
    new SourceRegistry(
      Math.min(256 * 1024 * 1024, Math.floor(budget.memoryBytes / 4)),
    );

  const stdout = process.stdout.write.bind(process.stdout);
  const stderr = process.stderr.write.bind(process.stderr);
  const parse = new ParsePoolOwner(options.retainWarm !== false);

  const warm: WarmSemanticPool = new WarmSemanticPool({
    ...budget,
    retain: options.retainWarm !== false,
    idleMs: options.idleMs,
    retainedSources: () => sources.retainedSnapshots(),
    trimSources: () => sources.clear(),
    inputSources: () => coordinator.capturedBuffers(),
    inputSourceRevision: () => coordinator.capturedRevision,
    retainedWorkerBytes: () => parse.bytes,
    trimOtherWorkers: () => parse.trim(),
  });

  const coordinator: IndexCoordinator = new IndexCoordinator({
    budget,
    reuseSource: (file, hash) => sources.reuse(file, hash),
    captureMemory: () => warm.captureMemory(),
    execute:
      options.execute ??
      createIndexExecution(
        sources,
        budget,
        undefined,
        warm,
        parse,
        options.writeLifecycle,
      ),
  });

  const client = new IndexServiceClient({
    coordinator,
    sources,
    warm,
    parse,
    stdout,
    stderr,
  });

  return {
    index: (request: IndexRequest, options?: ClientOptions) =>
      client.index(request, options),
    close: () => client.close(),
    stats: () => client.stats(),
  };
}

let command: ReturnType<typeof createIndexService> | undefined;

export function index(
  request: IndexRequest,
  options: ClientOptions = {},
): Promise<void> {
  command ??= createIndexService({ retainWarm: options.retainWarm });

  return command.index(request, options);
}

export async function closeIndexService(): Promise<void> {
  const selected = command;
  command = undefined;
  await selected?.close();
}
