import type { SharedFiles } from "../../../ts-runtime/shared-files.ts";
import type { SemanticContext, SemanticResponse } from "../protocol.ts";
import { SourceMemoryAccounting, sourceBuffers } from "./warm-memory.ts";
import { WarmPoolTelemetry } from "./warm-telemetry.ts";
import type { WarmPoolOptions } from "./warm-options.ts";
import type { WarmSlot } from "./warm-slot.ts";

export class WarmPoolState {
  closed = false;
  readonly slots = new Set<WarmSlot>();
  readonly telemetry = new WarmPoolTelemetry();
  private readonly sourceAccounting = new SourceMemoryAccounting();
  activeContext: SemanticContext | undefined;
  readonly passSources = new Set<SharedFiles>();
  stageReservation = 0;
  created = 0;
  reused = 0;
  evicted = 0;
  peak = 0;

  constructor(readonly options: WarmPoolOptions) {}

  assertOpen(): void {
    if (this.closed) throw new Error("Warm TS pool is not available");
  }

  get stats() {
    this.removeDead();

    return {
      workers: this.slots.size,
      active: [...this.slots].filter((slot) => slot.busy).length,
      created: this.created,
      reused: this.reused,
      evicted: this.evicted,
      memoryBytes: this.options.memoryBytes,
      retainedMemoryBytes: this.retainedBudget(),
      retainedBytes: this.retainedBytes(),
      estimatedBytes: this.estimated(),
      peakReservedBytes: this.peak,
      sharedBytes: this.sharedBytes(),
      processRssBytes: process.memoryUsage.rss(),
      processPeakRssBytes: process.resourceUsage().maxRSS * 1024,
      measuredProjectBytes: Object.fromEntries(this.telemetry.projectCosts),
      ...this.telemetry.totals,
      owners: [...this.slots].map((slot) => ({
        root: slot.root,
        threadId: slot.worker.threadId,
        generation: slot.generation,
        active: slot.busy,
        estimatedBytes: slot.charge,
        committedBytes: this.committedBytes(slot),
        retainedApis: slot.usage?.sessions.retainedApis ?? 0,
        dependencyReads: slot.usage?.dependencyReads ?? 0,
        liveProgramCount: slot.usage?.liveProgramCount ?? 0,
        sourceFileCount: slot.usage?.sourceFileCount ?? 0,
        sourceBytes: slot.usage?.sourceBytes ?? 0,
        configuredRootCount: slot.usage?.configuredRootCount ?? 0,
      })),
    };
  }

  captureMemory(): { usedBytes: number; buffers: Iterable<SharedArrayBuffer> } {
    return {
      usedBytes: this.nonSourceBytes(),
      buffers: sourceBuffers(
        this.slots,
        [...(this.options.retainedSources?.() ?? []), ...this.passSources],
        this.activeContext,
        this.options.inputSources?.() ?? [],
      ),
    };
  }

  observe(slot: WarmSlot, response: SemanticResponse): void {
    this.telemetry.observe(slot, response);
    this.recordPeak();
  }

  mainBytes(): number {
    const memory = process.memoryUsage();

    return memory.heapUsed + memory.external;
  }

  sharedBytes(): number {
    const retained = [
      ...(this.options.retainedSources?.() ?? []),
      ...this.passSources,
    ];

    return this.sourceAccounting.total(
      this.slots,
      retained,
      this.activeContext,
      this.options.inputSources?.() ?? [],
      this.options.inputSourceRevision?.(),
    );
  }

  estimated(): number {
    return this.nonSourceBytes() + this.sharedBytes();
  }

  nonSourceBytes(): number {
    let bytes =
      this.mainBytes() +
      Math.max(
        this.stageReservation,
        this.options.retainedWorkerBytes?.() ?? 0,
      );

    for (const slot of this.slots)
      bytes += Math.max(
        slot.busy ? slot.charge : this.committedBytes(slot),
        slot.reserved,
      );

    return bytes;
  }

  committedBytes(slot: WarmSlot): number {
    return Math.max(
      slot.charge,
      (slot.usage?.heapTotalBytes ?? 0) + (slot.usage?.externalBytes ?? 0),
    );
  }

  retainedBudget(): number {
    return Math.floor(this.options.memoryBytes / this.options.jobs);
  }

  retainedBytes(): number {
    let bytes = 0;

    for (const slot of this.slots) {
      if (!slot.busy) bytes += this.committedBytes(slot);
    }

    return bytes;
  }

  recordPeak(): void {
    this.peak = Math.max(this.peak, this.estimated());
  }

  removeDead(): void {
    for (const slot of this.slots) {
      if (slot.dead) this.slots.delete(slot);
    }
  }
}
