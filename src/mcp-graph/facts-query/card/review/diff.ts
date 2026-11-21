import type { Hunk } from "./model.ts";
import { diffPath } from "./git-path.ts";

/** Сырые куски `diff --git` … до следующего файла, ключ — путь после `b/`. */
export function splitRaw(diff: string): Map<string, string> {
  const out = new Map<string, string>();

  for (const part of diff.split(/^(?=diff --git )/m)) {
    if (!part.startsWith("diff --git ")) continue;

    const path = diffPath(part);

    if (!path) continue;

    out.set(path, part.endsWith("\n") ? part.slice(0, -1) : part);
  }

  return out;
}

function parseHunkHeader(
  line: string,
): { oldStart: number; newStart: number } | undefined {
  const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);

  if (!m) return undefined;

  return { oldStart: Number(m[1]), newStart: Number(m[2]) };
}

export function parseHunks(chunk: string): Hunk[] {
  const hunks: Hunk[] = [];
  let cur: Hunk | undefined;
  let oldLine = 0;
  let newLine = 0;

  for (const line of chunk.split("\n")) {
    const header = line.startsWith("@@ ") ? parseHunkHeader(line) : undefined;

    if (header) {
      cur = { lines: [] };
      hunks.push(cur);
      oldLine = header.oldStart;
      newLine = header.newStart;
      continue;
    }

    if (!cur || line === "" || line.startsWith("\\")) continue;

    if (line.startsWith("+")) {
      cur.lines.push({
        sign: "+",
        old: oldLine,
        new: newLine,
        text: line.slice(1),
      });

      newLine += 1;
    }

    else if (line.startsWith("-")) {
      cur.lines.push({
        sign: "-",
        old: oldLine,
        new: newLine,
        text: line.slice(1),
      });

      oldLine += 1;
    }

    else if (line.startsWith(" ")) {
      cur.lines.push({
        sign: " ",
        old: oldLine,
        new: newLine,
        text: line.slice(1),
      });

      oldLine += 1;
      newLine += 1;
    }
  }

  return hunks;
}
