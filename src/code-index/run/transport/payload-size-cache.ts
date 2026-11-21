/** Оценка привязана к неизменяемому значению и не продлевает срок жизни корпуса. */
import { semanticBytes } from "./semantic-bytes.ts";

const sizes = new WeakMap<object, number>();

export function rememberPayloadSize(value: object, bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 0)
    throw new RangeError("Invalid immutable payload byte estimate");

  sizes.set(value, bytes);
}

/** Право на готовую оценку потребляется до первой возможной семантической мутации. */
export function consumePayloadSize(value: unknown): number {
  if (value !== null && typeof value === "object") {
    const previous = sizes.get(value);
    sizes.delete(value);

    if (previous !== undefined) return previous;
  }

  return semanticBytes(value);
}

export function forgetPayloadSize(value: object | undefined): void {
  if (value) sizes.delete(value);
}
