import type { SourceSlice } from "@/api/source/types";

export function windowLines(
  slice: SourceSlice,
): { line: number; text: string }[] {
  const parts = slice.text.split("\n");
  const lines: { line: number; text: string }[] = [];

  for (let index = 0; index < parts.length; index += 1) {
    const text = parts[index];

    if (text === undefined) {
      continue;
    }

    lines.push({ line: slice.startLine + index, text });
  }

  return lines;
}
