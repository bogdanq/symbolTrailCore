/** Разбор name-status Git и слияние изменений рабочего дерева и коммитов. */
import { keepIndexPath } from "../file-graph/index-path.ts";
import type { GitRun } from "./git-run.ts";

function statusLetter(raw: string): string {
  const bare = raw.replace(/\d+$/, "");

  return bare.charAt(0);
}

function kept(rel: string, extensions: readonly string[]): string | null {
  const norm = rel.trim().replace(/\\/g, "/");

  if (!norm || !keepIndexPath(norm, extensions)) return null;

  return norm;
}

export type GitPathBucket = {
  touch: Set<string>;
  gone: Set<string>;
  commitDiff: Set<string>;
};

function addLine(
  bucket: GitPathBucket,
  line: string,
  extensions: readonly string[],
  inCommit: boolean,
): void {
  if (!line.includes("\t")) {
    const id = kept(line, extensions);

    if (!id) return;

    bucket.gone.delete(id);
    bucket.touch.add(id);

    return;
  }

  const parts = line.split("\t");
  const letter = statusLetter(parts[0] ?? "");

  if (letter === "D") {
    removePath(bucket, kept(parts[1] ?? "", extensions));

    return;
  }

  if (letter === "R") {
    removePath(bucket, kept(parts[1] ?? "", extensions));

    touchPath(
      bucket,
      kept(parts[2] ?? "", extensions),
      inCommit,
    );

    return;
  }

  if (letter === "C") {
    touchPath(
      bucket,
      kept(parts[2] ?? "", extensions),
      inCommit,
    );

    return;
  }

  if (letter !== "A" && letter !== "M" && letter !== "T") return;

  touchPath(
    bucket,
    kept(parts[1] ?? "", extensions),
    inCommit,
  );
}

function removePath(bucket: GitPathBucket, id: string | null): void {
  if (!id) return;

  bucket.touch.delete(id);
  bucket.commitDiff.delete(id);
  bucket.gone.add(id);
}

function touchPath(
  bucket: GitPathBucket,
  id: string | null,
  inCommit: boolean,
): void {
  if (!id) return;

  bucket.gone.delete(id);
  bucket.touch.add(id);

  if (inCommit) bucket.commitDiff.add(id);
}

export function keptIds(
  run: GitRun,
  extensions: readonly string[],
): Set<string> | null {
  if (!run || run.code !== 0) return null;

  const ids = new Set<string>();

  for (const line of run.stdout.split("\n")) {
    const id = kept(line, extensions);

    if (id) ids.add(id);
  }

  return ids;
}

export function consume(
  bucket: GitPathBucket,
  run: GitRun,
  extensions: readonly string[],
  inCommit: boolean,
): boolean {
  if (!run || run.code !== 0) return false;

  for (const line of run.stdout.split("\n")) {
    const trimmed = line.trim();

    if (!trimmed) continue;

    addLine(
      bucket,
      trimmed,
      extensions,
      inCommit,
    );
  }

  return true;
}
