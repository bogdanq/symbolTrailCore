import { createHash } from "crypto";
import * as fs from "fs";
import type { Fact } from "../../../../code-index/fact-graph/index.ts";
import type { GraphData } from "../../../types.ts";
import { readFileContentHash } from "../../../../sqlite/store.ts";
import { declsOnNewSide } from "./decl.ts";
import type { Hunk, Side } from "./model.ts";

function sha256File(absPath: string): string | null {
  try {
    return createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
  }

  catch {
    return null;
  }
}

/** content_hash строки file против байт на диске. Нет базы — по тексту ханка. */
export function indexSide(
  graph: GraphData,
  file: string,
  hunks: Hunk[],
  decls: Fact[],
): Side {
  const stored = graph.sql
    ? readFileContentHash(
        graph.sql.db,
        graph.sql.repo,
        file,
      )
    : undefined;

  const abs = graph.fileMap[file]?.absPath;

  if (stored && abs) {
    const live = sha256File(abs);

    if (live) return live === stored ? "new" : "old";
  }

  return declsOnNewSide(hunks, decls) ? "new" : "old";
}

/** Изменённые строки в координатах индекса: old — `-` и точка вставки, new — только `+`. */
export function changedLines(hunks: Hunk[], side: Side): number[] {
  const out: number[] = [];
  const seen = new Set<number>();

  for (const h of hunks) {
    for (const l of h.lines) {
      if (side === "old") {
        if (l.sign === " ") continue;

        if (!seen.has(l.old)) {
          seen.add(l.old);
          out.push(l.old);
        }
      }

      else if (l.sign === "+") {
        if (!seen.has(l.new)) {
          seen.add(l.new);
          out.push(l.new);
        }
      }
    }
  }

  return out;
}
