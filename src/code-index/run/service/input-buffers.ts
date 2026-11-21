import type { InputFiles } from "./input-files.ts";
import type { SharedSourceCapture } from "../../ts-runtime/shared-files.ts";

export type InputCaptureOptions = {
  reuse?: (file: string, hash: string) => SharedSourceCapture | undefined;
  memoryBytes?: number;
  retainedBuffers?: () => Iterable<SharedArrayBuffer>;
  captureMemory?: () => {
    usedBytes: number;
    buffers: Iterable<SharedArrayBuffer>;
  };
  onCreated?: (files: InputFiles) => void;
  onChanged?: () => void;
};

/** Считает физическую память общих буферов, включая заимствованные снимки. */
export class InputBuffers {
  private readonly buffers = new Set<SharedArrayBuffer>();
  private readonly externalBuffers: WeakSet<SharedArrayBuffer>;
  private readonly externalBytes: number;
  private ownBytes = 0;

  constructor(
    private readonly options: InputCaptureOptions,
    private readonly changed: () => void,
  ) {
    const external = new Set([
      ...(options.retainedBuffers?.() ?? []),
      ...(options.captureMemory?.().buffers ?? []),
    ]);

    let bytes = 0;

    for (const buffer of external) bytes += buffer.byteLength;

    this.externalBuffers = new WeakSet(external);
    this.externalBytes = bytes;
  }

  values(): Iterable<SharedArrayBuffer> {
    return this.buffers;
  }

  private checkMemory(bytes: number, reused?: SharedArrayBuffer): void {
    if (this.options.memoryBytes === undefined) return;

    const known =
      reused && (this.externalBuffers.has(reused) || this.buffers.has(reused));

    const total =
      this.externalBytes +
      this.ownBytes +
      (this.options.captureMemory?.().usedBytes ?? 0) +
      (known ? 0 : bytes);

    if (total > this.options.memoryBytes)
      throw new Error("Index input snapshots exceed the command memory budget");
  }

  retain(target: string, hash: string, bytes: Buffer): Uint8Array {
    const reused = this.options.reuse?.(target, hash);

    const backing =
      reused?.bytes.buffer instanceof SharedArrayBuffer &&
      reused.bytes.byteLength === bytes.length &&
      reused.bytes.byteOffset === 0 &&
      reused.bytes.byteLength === reused.bytes.buffer.byteLength
        ? reused.bytes.buffer
        : undefined;

    this.checkMemory(bytes.length, backing);
    const buffer = backing ?? new SharedArrayBuffer(bytes.length);
    const captured = new Uint8Array(buffer);

    if (!backing) captured.set(bytes);

    if (!this.buffers.has(buffer) && !this.externalBuffers.has(buffer))
      this.ownBytes += buffer.byteLength;

    if (!this.buffers.has(buffer)) {
      this.buffers.add(buffer);
      this.changed();
      this.options.onChanged?.();
    }

    return captured;
  }
}
