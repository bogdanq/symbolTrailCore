import { createFileResolver } from "../file-context.ts";
import type { SemanticResult } from "../protocol.ts";
import { PoolLifecycle } from "./lifecycle.ts";
import type { PoolExecution } from "./types.ts";
import { materializeTask } from "../task.ts";
import { semanticBytes } from "../payload-window.ts";
import { copyInlineContext } from "../immutable-context.ts";
import { contextForWorker } from "../worker-context.ts";
import {
  PersistentTscSessions,
  withPersistentTscSessions,
} from "../../../fact-graph/semantic/persistent-session.ts";

function createInlineResolver({
  context,
  progress,
  profile,
  queue,
}: PoolExecution) {
  // Собственные неизменяемые объявления разделяются; изменяемые данные остаются изолированы.
  return createFileResolver(
    copyInlineContext(contextForWorker(context, queue.jobsForWorker(0))),
    (name) => progress.observe({ type: "types", name }, process.pid),
    (name, phase) =>
      progress.observe({ type: "context", name, phase }, process.pid),
    profile
      ? (name, milliseconds) =>
          progress.observe(
            { type: "native-session", name, milliseconds },
            process.pid,
          )
      : undefined,
  );
}

function recordInlineWorker({ profile }: PoolExecution): void {
  if (!profile) return;

  profile.workers.push({
    index: 0,
    pid: process.pid,
    forkMs: 0,
    initSendMs: 0,
    initSendAckMs: 0,
    initMs: profile.workerStartupMs,
    readyMs: profile.workerStartupMs,
  });
}

export function runInline(task: PoolExecution): Map<number, SemanticResult> {
  const output = new Map<number, SemanticResult>();
  const lifecycle = new PoolLifecycle(task.profile);
  let resolver: ReturnType<typeof createFileResolver> | undefined;
  const sessions = new PersistentTscSessions(1);

  try {
    resolver = createInlineResolver(task);
    lifecycle.startResolving();
    recordInlineWorker(task);
    let job = task.queue.next(0);

    while (job) {
      const bytes =
        "payloadBytes" in job ? job.payloadBytes : semanticBytes(job);

      const release = task.flow?.reserve(bytes);

      try {
        const selected = job;

        const result = withPersistentTscSessions(sessions, () =>
          resolver!.resolveFile(
            structuredClone(materializeTask(selected, task.materialize)),
          ),
        );

        if (task.profile) task.flow?.observeResult(result);

        if (task.accept) task.accept(job, result);

        else output.set(result.seq, result);

        task.queue.complete(0);
        task.progress.complete(job, result);
      }

      finally {
        release?.();

        if (task.profile && task.flow)
          task.profile.payloadWindow = task.flow.stats();
      }

      job = task.queue.next(0);
    }
  }

  catch (error) {
    lifecycle.fail(error);
  }

  lifecycle.finishResolving();

  lifecycle.closeInline(() => {
    try {
      resolver?.close();
    }

    finally {
      sessions.close();
    }
  });

  return output;
}
