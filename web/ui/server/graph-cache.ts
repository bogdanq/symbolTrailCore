import type { IndexDb } from "../../../src/sqlite/open.ts";
import { readPublication } from "../../../src/sqlite/publication.ts";
import type { GraphPage } from "../src/api/graph/types.ts";

const MAX_SERIALIZED_BYTES = 32 * 1024 * 1024;
const MAX_ENTRIES = 16;
const TTL_MS = 60_000;

type Entry = {
  database: string;
  revision: string;
  expires: number;
  bytes: number;
  serialized: Buffer;
};

const entries = new Map<string, Entry>();
let retainedBytes = 0;

function remove(key: string): void {
  const entry = entries.get(key);

  if (!entry) return;

  retainedBytes -= entry.bytes;
  entries.delete(key);
}

export function cachedGraphJson(
  db: IndexDb,
  query: URLSearchParams,
  build: () => GraphPage,
): Buffer {
  if (db.inTransaction) return Buffer.from(JSON.stringify(build()), "utf8");

  return db.transaction(() => {
    const revision = readPublication(db);

    if (!revision || db.name === ":memory:")
      return Buffer.from(JSON.stringify(build()), "utf8");

    const params = new URLSearchParams(query);
    params.sort();
    const key = JSON.stringify([db.name, revision, params.toString()]);
    const now = Date.now();

    for (const [id, entry] of entries) {
      if (
        entry.expires <= now ||
        (entry.database === db.name && entry.revision !== revision)
      )
        remove(id);
    }

    const hit = entries.get(key);

    if (hit) {
      entries.delete(key);
      entries.set(key, hit);

      return hit.serialized;
    }

    const value = build();
    const serialized = Buffer.from(JSON.stringify(value), "utf8");
    const bytes = serialized.byteLength;

    if (bytes <= MAX_SERIALIZED_BYTES) {
      while (
        entries.size >= MAX_ENTRIES ||
        retainedBytes + bytes > MAX_SERIALIZED_BYTES
      ) {
        const oldest = entries.keys().next().value;

        if (oldest === undefined) break;

        remove(oldest);
      }

      entries.set(key, {
        database: db.name,
        revision,
        expires: now + TTL_MS,
        bytes,
        serialized,
      });

      retainedBytes += bytes;
    }

    return serialized;
  })();
}
