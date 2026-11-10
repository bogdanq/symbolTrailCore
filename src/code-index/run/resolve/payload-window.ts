/** Оценка сериализуемых данных и байтовое окно активных файлов, отдельно от TS heap. */
import { serialize } from "node:v8";

export const SEMANTIC_PAYLOAD_OVERHEAD_BYTES = 256;

const DEFAULT_PENDING_BYTES = 16 * 1024 * 1024;

/** Независимые вложенные значения считаются без скидки за повторные ссылки. */
export function semanticBytes(
  value: unknown,
  active = new WeakSet<object>(),
): number {
  if (typeof value === "string") return 16 + value.length * 2;

  if (typeof value === "bigint") return 64 + serialize(value).byteLength;

  if (value === null || typeof value !== "object") return 16;

  if (active.has(value)) return 16;

  if (ArrayBuffer.isView(value)) return 64 + value.byteLength;

  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer)
    return 64 + value.byteLength;

  if (value instanceof Date || value instanceof RegExp)
    return 64 + serialize(value).byteLength;

  active.add(value);
  let bytes = 32;

  if (value instanceof Map) {
    for (const [key, item] of value)
      bytes += semanticBytes(key, active) + semanticBytes(item, active);
  }

  else if (value instanceof Set || Array.isArray(value)) {
    for (const item of value) bytes += 16 + semanticBytes(item, active);
  }

  else {
    for (const key in value) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;

      bytes +=
        semanticBytes(key, active) +
        semanticBytes((value as Record<string, unknown>)[key], active);
    }
  }

  active.delete(value);

  return bytes;
}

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
