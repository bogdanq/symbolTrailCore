import fs from "node:fs/promises";
import type { BigIntStats } from "node:fs";

const MAX_BUFFERED_SOURCE_BYTES = 1024 * 1024;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 16_384;
const ENTRY_OVERHEAD_BYTES = 256;

export const MAX_MATCH_CACHE_BYTES = 1024 * 1024;

export type SourceMatch = [line: number, text: string];

type Entry = {
  signature: string;
  count: number;
  hits: Buffer;
  bytes: number;
};

export type BufferedSearchSource = {
  kind: "buffered";
  key: string | null;
  signature: string;
  text: string;
};

export type SearchSource =
  | BufferedSearchSource
  | { kind: "cached"; count: number; hits: Buffer }
  | { kind: "stream" };

const entries = new Map<string, Entry>();
let retainedBytes = 0;

function remove(key: string): void {
  const entry = entries.get(key);

  if (!entry) return;

  retainedBytes -= entry.bytes;
  entries.delete(key);
}

function signatureOf(info: BigIntStats): string {
  return `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
}

export async function readSearchSource(
  file: string,
  query: string,
  signal: AbortSignal,
): Promise<SearchSource> {
  const key = JSON.stringify([file, query]);

  try {
    const info = await fs.stat(file, { bigint: true });
    signal.throwIfAborted();
    const signature = signatureOf(info);
    const cached = entries.get(key);

    if (cached?.signature === signature) {
      entries.delete(key);
      entries.set(key, cached);

      return { kind: "cached", count: cached.count, hits: cached.hits };
    }

    remove(key);

    if (info.size > BigInt(MAX_BUFFERED_SOURCE_BYTES))
      return { kind: "stream" };

    const text = await fs.readFile(file, { encoding: "utf8", signal });
    const current = signatureOf(await fs.stat(file, { bigint: true }));
    signal.throwIfAborted();

    // Изменившийся во время чтения файл не должен закреплять старые совпадения.
    return {
      kind: "buffered",
      key: current === signature ? key : null,
      signature,
      text,
    };
  }

  catch (error: unknown) {
    remove(key);

    throw error;
  }
}

export function rememberSearchMatches(
  source: BufferedSearchSource,
  matches: readonly SourceMatch[],
): void {
  if (source.key === null) return;

  const hits = Buffer.from(JSON.stringify(matches), "utf8");
  const bytes = hits.byteLength + source.key.length * 2 + ENTRY_OVERHEAD_BYTES;

  if (bytes > MAX_MATCH_CACHE_BYTES) return;

  remove(source.key);

  while (
    entries.size >= MAX_CACHE_ENTRIES ||
    retainedBytes + bytes > MAX_CACHE_BYTES
  ) {
    const oldest = entries.keys().next().value;

    if (oldest === undefined) break;

    remove(oldest);
  }

  entries.set(source.key, {
    signature: source.signature,
    count: matches.length,
    hits,
    bytes,
  });

  retainedBytes += bytes;
}
