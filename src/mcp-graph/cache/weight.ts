/** Оценка удерживаемой модели с учётом циклов и общих объектов. */
export function cacheWeight(value: unknown, limit: number): number {
  const seen = new Set<object>();
  const pending: unknown[] = [value];
  let bytes = 0;

  while (pending.length && bytes <= limit) {
    const item = pending.pop();

    if (typeof item === "string") {
      bytes += item.length * 2;
      continue;
    }

    if (item === null || typeof item !== "object") {
      bytes += 8;
      continue;
    }

    if (seen.has(item)) continue;

    seen.add(item);
    bytes += 64;

    if (ArrayBuffer.isView(item) || item instanceof ArrayBuffer) {
      bytes += item.byteLength;
      continue;
    }

    if (item instanceof Map) {
      for (const [key, entry] of item) pending.push(key, entry);
    }

    else if (item instanceof Set || Array.isArray(item)) {
      for (const entry of item) pending.push(entry);
    }

    else {
      for (const [key, entry] of Object.entries(item)) {
        bytes += key.length * 2;
        pending.push(entry);
      }
    }
  }

  return Math.ceil(bytes);
}
