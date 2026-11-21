/** Реестр процессов и аварийное завершение исполнителя вместе с нативными детьми. */
import { execFileSync, type ChildProcess } from "node:child_process";
import { appendSemanticCleanupError } from "../../fact-graph/semantic/errors.ts";

const activeWorkers = new Set<WorkerLifecycle>();
const lifecycles = new WeakMap<ChildProcess, WorkerLifecycle>();

function killWorkerTree(worker: ChildProcess): void {
  if (!worker.pid) return;

  if (process.platform === "win32") {
    if (worker.exitCode !== null || worker.signalCode !== null) return;

    execFileSync(
      "taskkill",
      ["/PID", String(worker.pid), "/T", "/F"],
      { stdio: "ignore" },
    );

    return;
  }

  try {
    process.kill(-worker.pid, "SIGKILL");
  }

  catch (error) {
    if (
      !(error instanceof Error) ||
      !("code" in error) ||
      error.code !== "ESRCH"
    )
      throw error;
  }
}

class WorkerLifecycle {
  readonly worker: ChildProcess;
  readonly errors: unknown[] = [];
  closed = false;
  private directStopAttempted = false;

  constructor(worker: ChildProcess) {
    this.worker = worker;
    activeWorkers.add(this);

    worker.once("close", () => {
      this.closed = true;

      if (worker.exitCode !== 0 || worker.signalCode !== null) this.stop();

      activeWorkers.delete(this);
    });
  }

  /** Ошибки возвращает closeWorker; обработчики событий никогда их не выбрасывают. */
  stop(): void {
    try {
      killWorkerTree(this.worker);
    }

    catch (error) {
      this.errors.push(error);

      if (
        this.worker.exitCode !== null ||
        this.worker.signalCode !== null ||
        this.directStopAttempted
      )
        return;

      this.directStopAttempted = true;

      try {
        this.worker.kill("SIGKILL");
      }

      catch (fallback) {
        this.errors.push(fallback);
      }
    }
  }

  withCleanupErrors(primary: unknown): unknown {
    let failure = primary;

    for (const error of this.errors) {
      failure = appendSemanticCleanupError(failure, error);
    }

    this.errors.length = 0;

    return failure;
  }
}

export function lifecycleOf(worker: ChildProcess): WorkerLifecycle {
  let lifecycle = lifecycles.get(worker);

  if (!lifecycle) {
    lifecycle = new WorkerLifecycle(worker);
    lifecycles.set(worker, lifecycle);
  }

  return lifecycle;
}

process.once("exit", () => {
  for (const lifecycle of activeWorkers) {
    lifecycle.stop();

    for (const error of lifecycle.errors) {
      const detail = error instanceof Error ? error.message : String(error);

      process.stderr.write(
        `Semantic worker ${lifecycle.worker.pid} cleanup failed: ${detail}\n`,
      );
    }
  }
});
