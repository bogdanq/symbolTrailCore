import { serialize } from "node:v8";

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
