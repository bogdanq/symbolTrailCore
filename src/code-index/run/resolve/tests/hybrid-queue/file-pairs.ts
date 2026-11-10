import assert from "node:assert/strict";
import childProcess, {
  type ChildProcess,
  type ForkOptions,
} from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import type { TestContext } from "node:test";

class FilePairs {
  private readonly rootsBySeq = new Map<number, string>();
  private readonly pending = new Map<string, (() => void)[]>();

  private recordJob(message: unknown): void {
    if (
      message &&
      typeof message === "object" &&
      "type" in message &&
      message.type === "job" &&
      "job" in message
    ) {
      const job = message.job;

      assert.ok(
        job &&
          typeof job === "object" &&
          "seq" in job &&
          typeof job.seq === "number" &&
          "name" in job &&
          typeof job.name === "string",
      );

      this.rootsBySeq.set(job.seq, job.name);
    }
  }

  private deliver(
    listener: (...parameters: unknown[]) => void,
    parameters: unknown[],
  ): void {
    const message = parameters[0];

    if (
      message &&
      typeof message === "object" &&
      "type" in message &&
      message.type === "done" &&
      "result" in message
    ) {
      const result = message.result;

      assert.ok(
        result &&
          typeof result === "object" &&
          "seq" in result &&
          typeof result.seq === "number",
      );

      const name = this.rootsBySeq.get(result.seq);
      assert.ok(name);
      const pair = this.pending.get(name) ?? [];
      pair.push(() => listener(...parameters));
      this.pending.set(name, pair);

      if (pair.length === 2) {
        this.pending.delete(name);

        for (const deliver of pair) deliver();
      }

      return;
    }

    listener(...parameters);
  }

  attach(test: TestContext, worker: ChildProcess): void {
    const send = worker.send;

    test.mock.method(
      worker,
      "send",
      (message: unknown, ...parameters: unknown[]) => {
        this.recordJob(message);

        return Reflect.apply(
          send,
          worker,
          [message, ...parameters],
        ) as boolean;
      },
    );

    const on = worker.on.bind(worker);

    test.mock.method(
      worker,
      "on",
      (event: string, listener: (...parameters: unknown[]) => void) => {
        if (event !== "message") return on(event, listener);

        return on("message", (...parameters: unknown[]) =>
          this.deliver(listener, parameters),
        );
      },
    );
  }
}

export function holdFilePairs(test: TestContext): () => void {
  const fork = childProcess.fork;
  const pairs = new FilePairs();

  const mockedFork = test.mock.method(
    childProcess,
    "fork",
    (
      entry: string | URL,
      args: readonly string[] = [],
      options: ForkOptions = {},
    ) => {
      const worker = fork(
        entry,
        args,
        options,
      );

      if (String(entry).endsWith("/resolve/worker.ts"))
        pairs.attach(test, worker);

      return worker;
    },
  );

  syncBuiltinESMExports();

  return () => {
    mockedFork.mock.restore();
    syncBuiltinESMExports();
  };
}
