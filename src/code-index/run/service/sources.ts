/** Координатор удерживает ограниченный LRU неизменяемых снимков исходных байтов. */
import { fileKey } from "../../ts-runtime/file-key.ts";
import {
  createSharedFileBlocks,
  readSharedSource,
  sharedByteLength,
  type SharedFiles,
  type SharedSourceBlock,
  type SharedSourceCapture,
  type SharedSourcePlan,
  type SharedSourceReader,
} from "../../ts-runtime/shared-files.ts";

import { resolvePlan, sourceKey } from "./source-plan.ts";

const DEFAULT_SOURCE_BUDGET = 256 * 1024 * 1024;
const MAX_RETAINED_SNAPSHOTS = 16;

function blockKey(file: string, hash: string): string {
  return `${file}\0${hash}`;
}

function captureBlock(source: SharedSourceCapture): SharedSourceBlock {
  const content = source.bytes;

  const bytes =
    content.buffer instanceof SharedArrayBuffer &&
    content.byteOffset === 0 &&
    content.byteLength === content.buffer.byteLength
      ? content.buffer
      : new SharedArrayBuffer(content.byteLength);

  if (bytes !== content.buffer) new Uint8Array(bytes).set(content);

  return { path: fileKey(source.path), hash: source.hash, bytes };
}

export class SourceRegistry {
  private readonly snapshots = new Map<string, SharedFiles>();

  private readonly blocks = new Map<
    string,
    { source: SharedSourceBlock; references: number }
  >();

  private readonly buffers = new Map<SharedArrayBuffer, number>();

  private bytes = 0;
  private hits = 0;
  private misses = 0;

  constructor(private readonly maxBytes = DEFAULT_SOURCE_BUDGET) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0)
      throw new RangeError("Shared source byte budget must be nonnegative");
  }

  get stats() {
    return {
      hits: this.hits,
      misses: this.misses,
      bytes: this.bytes,
      count: this.snapshots.size,
    };
  }

  clear(): void {
    this.snapshots.clear();
    this.blocks.clear();
    this.buffers.clear();
    this.bytes = 0;
  }

  retainedSnapshots(): Iterable<SharedFiles> {
    return this.snapshots.values();
  }

  reuse(file: string, hash: string): SharedSourceCapture | undefined {
    const retained = this.blocks.get(
      blockKey(fileKey(file), hash.toLowerCase()),
    );

    if (!retained) return undefined;

    return {
      path: retained.source.path,
      hash: retained.source.hash,
      bytes: new Uint8Array(retained.source.bytes),
    };
  }

  get(plan: SharedSourcePlan, reader?: SharedSourceReader): SharedFiles {
    const resolved = resolvePlan(plan, reader);
    const key = sourceKey(resolved);
    const cached = this.snapshots.get(key);

    if (cached) {
      this.snapshots.delete(key);
      this.snapshots.set(key, cached);
      this.hits += 1;

      return cached;
    }

    this.misses += 1;
    const sources: SharedSourceBlock[] = [];

    for (const [file, hash] of resolved.hashes) {
      const cachedBlock = this.blocks.get(blockKey(file, hash));

      if (cachedBlock) {
        sources.push(cachedBlock.source);

        continue;
      }

      const capture = resolved.captures.get(file) ?? readSharedSource(file);

      if (fileKey(capture.path) !== file)
        throw new Error(`Source alias changed before the TS snapshot: ${file}`);

      if (capture.hash !== hash)
        throw new Error(`Source changed before the TS snapshot: ${file}`);

      sources.push(captureBlock(capture));
    }

    const snapshot = createSharedFileBlocks(sources, resolved.aliases);
    const size = sharedByteLength(snapshot);

    if (size === 0 || size > this.maxBytes) return snapshot;

    this.retain(
      key,
      snapshot,
      sources,
    );

    this.evict();

    return snapshot;
  }

  private retain(
    key: string,
    snapshot: SharedFiles,
    sources: SharedSourceBlock[],
  ): void {
    this.snapshots.set(key, snapshot);

    for (const source of sources) {
      const identity = blockKey(source.path, source.hash);
      const retained = this.blocks.get(identity);

      if (retained) retained.references += 1;

      else {
        this.blocks.set(identity, { source, references: 1 });
        const references = this.buffers.get(source.bytes) ?? 0;
        this.buffers.set(source.bytes, references + 1);

        if (references === 0) this.bytes += source.bytes.byteLength;
      }
    }
  }

  private evict(): void {
    while (
      this.bytes > this.maxBytes ||
      this.snapshots.size > MAX_RETAINED_SNAPSHOTS
    ) {
      const oldest = this.snapshots.entries().next().value;

      if (!oldest) break;

      this.snapshots.delete(oldest[0]);

      for (const [file, , , hash] of oldest[1].files) {
        const identity = blockKey(file, hash);
        const retained = this.blocks.get(identity);

        if (!retained)
          throw new Error(`Missing retained source block: ${file}`);

        retained.references -= 1;

        if (retained.references === 0) {
          this.blocks.delete(identity);
          const buffer = retained.source.bytes;
          const references = this.buffers.get(buffer);

          if (references === undefined)
            throw new Error(`Missing retained source buffer: ${file}`);

          if (references === 1) {
            this.buffers.delete(buffer);
            this.bytes -= buffer.byteLength;
          }

          else this.buffers.set(buffer, references - 1);
        }
      }
    }
  }
}
