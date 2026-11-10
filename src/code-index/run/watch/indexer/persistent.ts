import type { ChildProcess } from "node:child_process";
import type { IndexRun } from "../../../../cli/args.ts";
import { startIndexerChild } from "./child.ts";

type PendingBuild = {
  id: number;
  resolve: () => void;
  reject: (error: unknown) => void;
  stopping: () => boolean;
};

/** Один процесс обслуживает последовательные обновления TS API. */
class PersistentIndexer {
  private child: ChildProcess | undefined;
  private sequence = 0;
  private pending: PendingBuild | undefined;

  private receive(message: unknown): void {
    if (!message || typeof message !== "object" || !("requestId" in message))
      return;

    if (
      !this.pending ||
      message.requestId !== this.pending.id ||
      !("type" in message)
    )
      return;

    const active = this.pending;
    this.pending = undefined;

    if (message.type === "done") active.resolve();

    else active.reject(
        new Error(
          "error" in message
            ? String(message.error)
            : "Persistent indexer failed",
        ),
      );
  }

  private ensureChild(): ChildProcess {
    if (this.child?.connected) return this.child;

    const selected = startIndexerChild(true);
    this.child = selected;
    selected.on("message", (message: unknown) => this.receive(message));

    selected.on("error", (error) => {
      if (this.child !== selected) return;

      const active = this.pending;
      this.pending = undefined;
      active?.reject(error);
    });

    selected.once("exit", (code, signal) => {
      if (this.child !== selected) return;

      this.child = undefined;
      const active = this.pending;
      this.pending = undefined;

      if (!active) return;

      if (active.stopping()) active.resolve();

      else active.reject(
          new Error(`persistent indexer exited: ${signal ?? code}`),
        );
    });

    return selected;
  }

  run(
    selected: IndexRun,
    rebuild: boolean,
    changedPaths: string[],
    stopping: () => boolean,
  ): Promise<void> {
    if (this.pending)
      return Promise.reject(
        new Error("Persistent indexer already has an active build"),
      );

    const active = this.ensureChild();
    const requestId = ++this.sequence;

    return new Promise((resolve, reject) => {
      this.pending = { id: requestId, resolve, reject, stopping };

      active.send(
        { run: selected, rebuild, changedPaths, requestId },
        (error) => {
          if (!error || this.pending?.id !== requestId) return;

          this.pending = undefined;
          reject(error);
        },
      );
    });
  }

  stop(timeoutMs: number): () => void {
    const active = this.child;

    const force = setTimeout(() => {
      if (
        !active?.pid ||
        active.exitCode !== null ||
        active.signalCode !== null
      )
        return;

      if (process.platform === "win32") active.kill("SIGKILL");

      else process.kill(-active.pid, "SIGKILL");
    }, timeoutMs);

    force.unref();

    if (active?.connected) active.send({ type: "close" });

    return () => clearTimeout(force);
  }
}

export function createPersistentIndexer() {
  const indexer = new PersistentIndexer();

  return { run: indexer.run.bind(indexer), stop: indexer.stop.bind(indexer) };
}
