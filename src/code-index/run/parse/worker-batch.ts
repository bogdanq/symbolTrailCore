/** Один listener отмены обслуживает пакет и дожидается уничтожения всего пула. */
import type Piscina from "piscina";
import { capturedSource } from "../input/captured-sources.ts";
import type { ParsePoolOwner } from "./pool-owner.ts";
import type { ParseProfile } from "./parse-profile.ts";
import type { WorkerJob, WorkerResult } from "./worker-protocol.ts";

type CloseResult = { ok: true } | { ok: false; error: unknown };

type BatchContext = {
  pool: Piscina<WorkerJob, WorkerResult>;
  owner: ParsePoolOwner;
  signal?: AbortSignal;
  profile?: ParseProfile;
};

export class ParseWorkerBatch {
  private destruction: Promise<CloseResult> | undefined;

  constructor(private readonly context: BatchContext) {
    context.signal?.addEventListener(
      "abort",
      this.onAbort,
      { once: true },
    );
  }

  private readonly onAbort = (): void => {
    this.destruction ??= Promise.resolve()
      .then(() => this.context.owner.close())
      .then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
      );
  };

  async run(file: WorkerJob): Promise<WorkerResult> {
    const { pool, owner, profile, signal } = this.context;
    profile?.submitted();
    const source = capturedSource(file.absPath);

    const result = await pool.run(
      source
        ? { ...file, source: { bytes: source.bytes, hash: source.hash } }
        : file,
    );

    signal?.throwIfAborted();
    profile?.received(result.elapsedMs);
    owner.observe(result);

    return result;
  }

  async close(success: boolean): Promise<void> {
    const { owner, profile, signal } = this.context;
    signal?.removeEventListener("abort", this.onAbort);
    profile?.destroying();

    const result: CloseResult = this.destruction
      ? await this.destruction
      : { ok: true };

    await owner.release(success);
    profile?.finish();

    if (!result.ok) throw result.error;
  }
}
