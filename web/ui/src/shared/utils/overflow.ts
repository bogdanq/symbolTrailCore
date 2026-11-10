export const OVERFLOW_INLINE = 3;

export type OverflowMode = "empty" | "inline" | "popup";

export function overflowMode(count: number): OverflowMode {
  if (count <= 0) {
    return "empty";
  }

  if (count <= OVERFLOW_INLINE) {
    return "inline";
  }

  return "popup";
}
