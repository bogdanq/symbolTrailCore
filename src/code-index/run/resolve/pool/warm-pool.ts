/** Команда владеет ограниченным набором исполнителей, пригодных для следующего watch-прохода. */
import fs from "node:fs";
import type {
  SharedFiles,
  SharedSourcePlan,
} from "../../../ts-runtime/shared-files.ts";
import { fileKey } from "../../../ts-runtime/file-key.ts";
import {
  capturedSource,
  capturedSourceBuffers,
} from "../../input/captured-sources.ts";
import type { SemanticResult } from "../protocol.ts";
import type { PoolExecution } from "./types.ts";
import { PARSE_WORKER_BYTES } from "./warm-memory.ts";
import type { WarmPoolOptions } from "./warm-options.ts";
import { WarmPoolState } from "./warm-state.ts";
import { WarmPoolCapacity, WARM_POOL_IDLE_MS } from "./warm-capacity.ts";
import { WarmPoolExecution } from "./warm-execution.ts";

export class WarmSemanticPool {
  private readonly state: WarmPoolState;
  private readonly capacity: WarmPoolCapacity;
  private running: Promise<Map<number, SemanticResult>> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private backgroundError: unknown;

  constructor(options: WarmPoolOptions) {
    if (!Number.isSafeInteger(options.jobs) || options.jobs < 1)
      throw new RangeError("Warm TS worker count must be positive");

    if (!Number.isSafeInteger(options.memoryBytes) || options.memoryBytes < 1)
      throw new RangeError("Warm TS memory budget must be positive");

    this.state = new WarmPoolState(options);
    this.capacity = new WarmPoolCapacity(this.state);
  }

  get stats() {
    return this.state.stats;
  }

  async preparePass(jobs: number): Promise<void> {
    this.state.stageReservation =
      Math.min(jobs, this.state.options.jobs) * PARSE_WORKER_BYTES;

    await this.capacity.makeRoom(0);
  }

  async prepareSources(plan: SharedSourcePlan): Promise<void> {
    this.state.stageReservation = 0;
    const files = new Set<string>();
    const capturedBuffers = new Set(capturedSourceBuffers());

    const versions = new Map(
      plan.versions.map(([file, hash]) => [fileKey(file), hash]),
    );

    let bytes = 0;

    for (const file of plan.files) {
      const captured = capturedSource(file);

      if (
        captured?.bytes.buffer instanceof SharedArrayBuffer &&
        capturedBuffers.has(captured.bytes.buffer) &&
        versions.get(fileKey(file)) === captured.hash
      )
        continue;

      const physical = fs.realpathSync.native(file);

      if (files.has(physical)) continue;

      files.add(physical);
      bytes += fs.statSync(physical).size;
    }

    await this.capacity.makeRoom(bytes);
  }

  captureSources(snapshot: SharedFiles): void {
    this.state.passSources.add(snapshot);
    this.state.recordPeak();
  }

  captureMemory(): ReturnType<WarmPoolState["captureMemory"]> {
    return this.state.captureMemory();
  }

  async finishPass(): Promise<void> {
    this.state.stageReservation = 0;
    this.state.passSources.clear();

    if (this.state.options.retain === false) await this.capacity.trimIdle(true);

    else {
      await this.capacity.trimRetainedMemory();
      await this.capacity.makeRoom(0);
      this.scheduleIdle();
    }
  }

  async run(task: PoolExecution): Promise<Map<number, SemanticResult>> {
    if (this.state.closed || this.running)
      throw new Error("Warm TS pool is not available");

    clearTimeout(this.timer);
    this.state.stageReservation = 0;
    this.state.activeContext = task.context;

    try {
      this.running = new WarmPoolExecution(
        this.state,
        this.capacity,
        task,
      ).run();

      return await this.running;
    }

    finally {
      this.state.activeContext = undefined;
      this.running = undefined;
      this.scheduleIdle();
    }
  }

  async close(): Promise<void> {
    this.state.closed = true;
    const running = this.running;
    clearTimeout(this.timer);

    const results = await Promise.allSettled(
      [...this.state.slots].map((slot) => this.capacity.evict(slot, slot.busy)),
    );

    // Ошибку запуска получает его вызывающий; закрытие ждёт завершения освобождения.
    if (running) await Promise.allSettled([running]);

    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }

    if (this.backgroundError) throw this.backgroundError;
  }

  scheduleIdle(): void {
    clearTimeout(this.timer);

    if (
      this.state.closed ||
      this.state.options.retain === false ||
      this.state.slots.size === 0
    )
      return;

    const now = performance.now();
    const idleMs = this.state.options.idleMs ?? WARM_POOL_IDLE_MS;

    const remaining = Math.min(
      ...[...this.state.slots]
        .filter((slot) => !slot.busy)
        .map((slot) => Math.max(1, idleMs - (now - slot.lastUsed))),
    );

    if (!Number.isFinite(remaining)) return;

    this.timer = setTimeout(() => {
      void this.capacity
        .trimIdle(false)
        .then(() => this.scheduleIdle())
        .catch((error: unknown) => {
          this.backgroundError = error;
        });
    }, remaining);

    this.timer.unref();
  }
}
