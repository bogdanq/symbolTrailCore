/** Чтение файлового и Git-состояния; недоступные данные обозначаются null. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import type { Node } from "../../../code-index/file-graph";
import type { StoredRepoState } from "../../types";

export type ContentScan = { files: string[]; stamps: string[] };

export function contentHashOf(absPath: string): string | null {
  try {
    return createHash("sha256").update(fs.readFileSync(absPath)).digest("hex");
  }

  catch {
    return null;
  }
}

export function fileStampOf(
  absPath: string,
): { size: number; mtimeNs: string } | null {
  try {
    const st = fs.statSync(absPath, { bigint: true });

    // Неточный stamp нельзя использовать для пропуска изменившегося файла.
    if (st.size > BigInt(Number.MAX_SAFE_INTEGER) || st.size < BigInt(0))
      return null;

    return { size: Number(st.size), mtimeNs: st.mtimeNs.toString() };
  }

  catch {
    return null;
  }
}

export function scanContentChange(
  fileMap: Record<string, Node>,
  prev: StoredRepoState,
): ContentScan {
  const files: string[] = [];
  const stamps: string[] = [];

  for (const id of Object.keys(fileMap)) {
    const node = fileMap[id];

    if (!node) continue;

    const stored = prev.files[id];

    if (!stored) {
      files.push(id);
      continue;
    }

    const stamp = fileStampOf(node.absPath);

    if (
      stored.size != null &&
      stored.mtimeNs != null &&
      stamp &&
      stored.size === stamp.size &&
      stored.mtimeNs === stamp.mtimeNs
    ) {
      continue;
    }

    const hash = contentHashOf(node.absPath);

    if (stored.contentHash !== hash) {
      files.push(id);
      continue;
    }

    if (stamp) stamps.push(id);
  }

  return { files, stamps };
}

export function headShaOf(root: string): string | null {
  try {
    const sha = execFileSync(
      "git",
      ["rev-parse", "HEAD"],
      {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
    ).trim();

    return sha || null;
  }

  catch {
    return null;
  }
}
