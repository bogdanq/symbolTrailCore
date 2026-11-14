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

type CachedResult =
  | { value: GraphPage; serialized?: Buffer }
  | { value?: undefined; serialized: Buffer };

function remove(key: string): void {
  const entry = entries.get(key);

  if (!entry) return;

  retainedBytes -= entry.bytes;
  entries.delete(key);
}

export function cachedGraph(
  db: IndexDb,
  query: URLSearchParams,
  build: () => GraphPage,
): GraphPage {
  const result = graphResult(
    db,
    query,
    build,
  );

  if (result.value) return result.value;

  if (!result.serialized) throw new Error("нет данных графа");

  return JSON.parse(result.serialized.toString("utf8")) as GraphPage;
}

export function cachedGraphJson(
  db: IndexDb,
  query: URLSearchParams,
  build: () => GraphPage,
): Buffer {
  const result = graphResult(
    db,
    query,
    build,
  );

  return result.serialized ?? Buffer.from(JSON.stringify(result.value), "utf8");
}

function graphResult(
  db: IndexDb,
  query: URLSearchParams,
  build: () => GraphPage,
): CachedResult {
  if (db.inTransaction) return { value: build() };

  return db.transaction(() => {
    const revision = readPublication(db);

    if (!revision || db.name === ":memory:") return { value: build() };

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

      return { serialized: hit.serialized };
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

    return { value, serialized };
  })();
}
