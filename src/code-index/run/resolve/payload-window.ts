/** Оценка сериализуемых данных и байтовое окно активных файлов, отдельно от TS heap. */
import { semanticBytes } from "../transport/semantic-bytes.ts";

export { semanticBytes } from "../transport/semantic-bytes.ts";

export const SEMANTIC_PAYLOAD_OVERHEAD_BYTES = 256;

const DEFAULT_PENDING_BYTES = 16 * 1024 * 1024;

export class PayloadWindow {
  private used = 0;
  private peak = 0;
  private active = 0;
  private materialized = 0;
  private maximumJob = 0;
  private maximumResult = 0;
  private oversized = 0;
  private oversizedResults = 0;

  constructor(
    readonly limitBytes = Number(
      process.env.FILEGRAPH_TSC_PENDING_BYTES ?? DEFAULT_PENDING_BYTES,
    ),
  ) {
    if (!Number.isSafeInteger(limitBytes) || limitBytes < 1)
      throw new RangeError(
        "Semantic pending byte budget must be a positive integer",
      );
  }

  canReserve(bytes: number): boolean {
    return this.active === 0 || this.used + bytes <= this.limitBytes;
  }

  reserve(bytes: number): () => void {
    if (!Number.isSafeInteger(bytes) || bytes < 0 || !this.canReserve(bytes))
      throw new RangeError(
        `Semantic payload cannot enter the byte window: ${bytes}`,
      );

    this.active += 1;
    this.used += bytes;
    this.peak = Math.max(this.peak, this.used);
    this.maximumJob = Math.max(this.maximumJob, bytes);
    this.materialized += 1;

    if (bytes > this.limitBytes) this.oversized += 1;

    let released = false;

    return () => {
      if (released) return;

      released = true;
      this.used -= bytes;
      this.active -= 1;
    };
  }

  observeResult(result: unknown): void {
    const bytes = semanticBytes(result);
    this.maximumResult = Math.max(this.maximumResult, bytes);

    if (bytes > this.limitBytes) this.oversizedResults += 1;
  }

  stats() {
    return {
      limitBytes: this.limitBytes,
      activePayloadBytes: this.used,
      peakPayloadBytes: this.peak,
      maximumJobBytes: this.maximumJob,
      maximumResultBytes: this.maximumResult,
      oversizedJobs: this.oversized,
      oversizedResults: this.oversizedResults,
      materializedJobs: this.materialized,
      bufferedResults: 0,
    };
  }
}
