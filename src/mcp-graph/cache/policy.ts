/** Политика пространства и причины удаления, наблюдаемые его владельцем. */
export type CacheRemoval = "expired" | "evicted" | "invalidated" | "replaced";

export type CachePolicy<Value> = {
  /** Без TTL запись хранится до вытеснения или явной очистки. */
  ttlMs?: number;
  maxEntryBytes?: number;
  weight: (key: string, value: Value) => number;
  valid?: (value: Value) => boolean;
  removed?: (value: Value, reason: CacheRemoval) => void;
};

export function validateCachePolicy(
  policy: Pick<CachePolicy<unknown>, "ttlMs" | "maxEntryBytes">,
): void {
  if (
    policy.ttlMs !== undefined &&
    (!Number.isFinite(policy.ttlMs) || policy.ttlMs < 0)
  )
    throw new RangeError("ttlMs must be a nonnegative finite number");

  if (
    policy.maxEntryBytes !== undefined &&
    (!Number.isSafeInteger(policy.maxEntryBytes) || policy.maxEntryBytes < 0)
  )
    throw new RangeError("maxEntryBytes must be a nonnegative safe integer");
}
