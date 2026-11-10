/** Состояние исходников и план инкрементальной записи. */
import { createHash } from "crypto";
import { execFileSync } from "child_process";
import * as fs from "fs";
import type { Node, OutEdge } from "../../code-index/file-graph";
import type { IndexDb } from "../open";
import type { RepoMaps, RepoWritePlan, StoredRepoState } from "../types";
import { withImmediate } from "../tx";
import { publishIndex } from "../publication";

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

export function updateHeadSha(
  db: IndexDb,
  repoName: string,
  root: string,
  headSha?: string | null,
): void {
  const sha = headSha === undefined ? headShaOf(root) : headSha;

  if (!sha) return;

  withImmediate(db, () => {
    const updated = db
      .prepare(
        "UPDATE repo SET head_sha = ? WHERE name = ? AND head_sha IS NOT ?",
      )
      .run(sha, repoName, sha);

    if (updated.changes) publishIndex(db);
  });
}

export function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids)].sort();
}

export function outEdgesChanged(
  prev: OutEdge[] | undefined,
  next: OutEdge[],
): boolean {
  const a = [...(prev ?? [])].map(edgeKey).sort();
  const b = next.map(edgeKey).sort();

  if (a.length !== b.length) return true;

  return a.some((k, i) => k !== b[i]);
}

function edgeKey(edge: OutEdge): string {
  const specs = [...edge.specifiers].sort().join(",");

  const range = edge.importRange ? JSON.stringify(edge.importRange) : "";

  return `${edge.to}\0${edge.kind}\0${edge.repo ?? ""}\0${specs}\0${edge.line ?? ""}\0${edge.sideEffect ?? ""}\0${range}`;
}

export function planRepoWrite(args: {
  prev: StoredRepoState | undefined;
  maps: RepoMaps;
  /** id, у которых сменился resolve `to` (или нужно обновить out при том же hash). */
  edgeDirty?: string[];
  /** barrels: текст тот же, цель сменила exports. */
  exportDirty?: string[];
  /** файлы в git diff vs prev HEAD, либо blame-sha не предок HEAD (пусто prev → все id). */
  blameDirty?: string[] | "all";
  /** Уже посчитанный проход size/mtime/hash. Без него план считает сам, один раз. */
  content?: ContentScan;
}): RepoWritePlan | null {
  const { prev, maps } = args;

  if (!prev) return null;

  const scanned = args.content ?? scanContentChange(maps.fileMap, prev);

  const files = scanned.files.filter((id) => maps.fileMap[id]);

  const stamps = scanned.stamps.filter((id) => maps.fileMap[id]);

  const edges: string[] = [];
  const exports: string[] = [];
  const changed = new Set(files);
  const edgeHint = new Set(args.edgeDirty ?? []);
  const exportHint = new Set(args.exportDirty ?? []);

  for (const id of Object.keys(maps.fileMap)) {
    if (changed.has(id)) continue;

    if (edgeHint.has(id)) edges.push(id);

    if (exportHint.has(id)) exports.push(id);
  }

  let blame: string[];

  if (prev.headSha == null || prev.headSha === "") {
    blame = Object.keys(maps.fileMap);
  }

  else if (args.blameDirty === "all") {
    blame = Object.keys(maps.fileMap);
  }

  else {
    blame = [...(args.blameDirty ?? []), ...files].filter(
      (id) => maps.fileMap[id],
    );
  }

  return {
    files: uniqueIds(files),
    edges: uniqueIds(edges),
    exports: uniqueIds(exports),
    blame: uniqueIds(blame),
    stamps: uniqueIds(stamps),
  };
}
