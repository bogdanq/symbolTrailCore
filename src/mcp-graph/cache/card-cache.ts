import { CacheNamespace, type CacheRead } from "./namespace.ts";
import { ExpiryIndex } from "./expiry-index.ts";
import {
  validateCachePolicy,
  type CachePolicy,
  type CacheRemoval,
} from "./policy.ts";

export type { CachePolicy, CacheRemoval } from "./policy.ts";

type CacheEntry = {
  namespace: string;
  key: string;
  value: unknown;
  bytes: number;
  expiresAt: number;
  order: number;
  valid: () => boolean;
  removed: (reason: CacheRemoval) => void;
};

export class CardCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly names = new Map<string, number>();
  private readonly reads = new Map<string, { hits: number; misses: number }>();
  private readonly owners = new WeakMap<object, number>();
  private readonly expirations = new ExpiryIndex();
  private nextOwner = 0;
  private nextOrder = 0;
  private usedBytes = 0;

  constructor(
    private readonly maxBytes: number,
    private readonly now: () => number = Date.now,
  ) {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0)
      throw new RangeError("maxBytes must be a nonnegative safe integer");
  }

  ownerId(owner: object): number {
    let id = this.owners.get(owner);

    if (id === undefined) {
      id = this.nextOwner++;
      this.owners.set(owner, id);
    }

    return id;
  }

  namespace<Value>(name: string, policy: CachePolicy<Value>) {
    if (this.names.has(name))
      throw new Error(`Duplicate cache namespace: ${name}`);

    validateCachePolicy(policy);

    this.names.set(name, 0);
    this.reads.set(name, { hits: 0, misses: 0 });

    return new CacheNamespace<Value>({
      get: (key, now) =>
        this.read<Value>(
          name,
          key,
          now,
        ),
      set: (key, value, now) =>
        this.write(
          name,
          key,
          value,
          policy,
          now,
        ),
      clear: () => this.clear(name),
      age: (prefix, at) => {
        if (policy.ttlMs !== undefined)
          this.age(
            name,
            prefix,
            at + policy.ttlMs,
          );
      },
      revision: () => this.names.get(name)!,
      stats: () => this.stats(name),
    });
  }

  private read<Value>(
    namespace: string,
    key: string,
    now = this.now(),
  ): CacheRead<Value> {
    const id = JSON.stringify([namespace, key]);
    const entry = this.entries.get(id);

    if (!entry) {
      this.reads.get(namespace)!.misses++;

      return { hit: false };
    }

    if (entry.expiresAt <= now || !entry.valid()) {
      this.remove(id, entry.expiresAt <= now ? "expired" : "invalidated");
      this.reads.get(namespace)!.misses++;

      return { hit: false };
    }

    this.entries.delete(id);
    this.entries.set(id, entry);
    entry.order = this.nextOrder++;
    this.reads.get(namespace)!.hits++;

    return { hit: true, value: entry.value as Value };
  }

  private write<Value>(
    namespace: string,
    key: string,
    value: Value,
    policy: CachePolicy<Value>,
    now = this.now(),
  ): void {
    const bytes = policy.weight(key, value);

    if (!Number.isSafeInteger(bytes) || bytes < 0)
      throw new RangeError("cache weight must be a nonnegative safe integer");

    const id = JSON.stringify([namespace, key]);

    this.prune(now);
    this.remove(id, "replaced");

    if (
      bytes > Math.min(this.maxBytes, policy.maxEntryBytes ?? this.maxBytes) ||
      policy.ttlMs === 0
    )
      return;

    while (this.usedBytes + bytes > this.maxBytes) {
      const oldest = this.entries.keys().next();

      if (oldest.done) break;

      this.remove(oldest.value, "evicted");
    }

    const expiresAt =
      policy.ttlMs === undefined ? Infinity : now + policy.ttlMs;

    this.entries.set(id, {
      namespace,
      key,
      value,
      bytes,
      expiresAt,
      order: this.nextOrder++,
      valid: () => policy.valid?.(value) ?? true,
      removed: (reason) => policy.removed?.(value, reason),
    });

    if (policy.ttlMs !== undefined) this.expirations.set(id, expiresAt);

    this.usedBytes += bytes;
  }

  private remove(id: string, reason: CacheRemoval): void {
    const entry = this.entries.get(id);

    if (!entry) return;

    this.entries.delete(id);
    this.expirations.delete(id);
    this.usedBytes -= entry.bytes;
    entry.removed(reason);
  }

  prune(now = this.now()): void {
    this.expirations.prune({
      entries: this.entries,
      now,
      revision: () => this.nextOrder,
      expire: (id) => this.remove(id, "expired"),
    });
  }

  clear(namespace?: string): void {
    for (const [name, revision] of this.names) {
      if (namespace === undefined || namespace === name)
        this.names.set(name, revision + 1);
    }

    for (const [id, entry] of this.entries) {
      if (namespace === undefined || entry.namespace === namespace)
        this.remove(id, "invalidated");
    }
  }

  /** Управляемое старение позволяет проверять TTL без ожидания настенных часов. */
  private age(namespace: string, prefix: string, expiresAt: number): void {
    this.nextOrder++;

    for (const [id, entry] of this.entries) {
      if (entry.namespace === namespace && entry.key.startsWith(prefix)) {
        entry.expiresAt = expiresAt;
        this.expirations.set(id, expiresAt);
      }
    }
  }

  stats(namespace?: string) {
    this.prune();

    let entries = 0;
    let bytes = 0;
    let hits = 0;
    let misses = 0;

    for (const [name, counts] of this.reads) {
      if (namespace === undefined || namespace === name) {
        hits += counts.hits;
        misses += counts.misses;
      }
    }

    for (const entry of this.entries.values()) {
      if (namespace === undefined || entry.namespace === namespace) {
        entries++;
        bytes += entry.bytes;
      }
    }

    return { entries, bytes, hits, misses };
  }
}

const CARD_CACHE_BYTES = 120 * 1024 * 1024;

export const cardCache = new CardCache(CARD_CACHE_BYTES);
