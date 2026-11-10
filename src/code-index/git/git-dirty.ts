/** git diff vs prev HEAD (+ working tree) и blame-sha не предок HEAD → id файлов file-map. */
import { execFile } from "child_process";
import * as path from "path";
import { promisify } from "util";
import type { Node } from "../file-graph/types.ts";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return stdout;
  } catch {
    return null;
  }
}

async function collectDiffPaths(cwd: string, prevHead: string): Promise<Set<string>> {
  const paths = new Set<string>();
  const addLines = (raw: string | null) => {
    if (!raw) return;
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (trimmed) paths.add(trimmed);
    }
  };
  addLines(await git(cwd, ["diff", "--name-only", prevHead, "HEAD"]));
  addLines(await git(cwd, ["diff", "--name-only", "HEAD"]));
  addLines(await git(cwd, ["diff", "--name-only", "--cached"]));
  addLines(await git(cwd, ["ls-files", "--others", "--exclude-standard"]));
  return paths;
}

function isZeroSha(sha: string): boolean {
  return /^0+$/.test(sha);
}

/** Один `merge-base --is-ancestor` на sha. Ненулевой код — sha не предок HEAD (в том числе объект уже не commit). */
async function shaIsAncestorOfHead(gitCwd: string, sha: string): Promise<boolean> {
  return (await git(gitCwd, ["merge-base", "--is-ancestor", sha, "HEAD"])) != null;
}

/**
 * id, у которых в сохранённом blame есть ненулевой sha не-предок HEAD.
 * Нулевой sha незакоммиченных строк не считается пропавшим коммитом.
 */
async function staleBlameIds(
  gitCwd: string,
  fileMap: Record<string, Node>,
  storedBlame: readonly { file: string; sha: string }[] | undefined,
): Promise<string[]> {
  if (!storedBlame?.length) return [];
  const filesBySha = new Map<string, Set<string>>();
  for (const row of storedBlame) {
    if (!fileMap[row.file] || !row.sha || isZeroSha(row.sha)) continue;
    const files = filesBySha.get(row.sha) ?? new Set<string>();
    files.add(row.file);
    filesBySha.set(row.sha, files);
  }
  const ids = new Set<string>();
  for (const [sha, files] of filesBySha) {
    if (await shaIsAncestorOfHead(gitCwd, sha)) continue;
    for (const id of files) ids.add(id);
  }
  return [...ids];
}

/**
 * Файлы, чья история могла смениться с prev HEAD.
 * Пустой prev → `"all"` (L4 целиком). Нет git → [].
 * `storedBlame` — строки `blame` из базы: ненулевой sha не-предок HEAD добавляет id к diff.
 */
export async function blameDirtyIds(
  gitCwd: string,
  prevHead: string | null | undefined,
  fileMap: Record<string, Node>,
  storedBlame?: readonly { file: string; sha: string }[],
): Promise<string[] | "all"> {
  if (prevHead == null || prevHead === "") return "all";
  if ((await git(gitCwd, ["rev-parse", "--is-inside-work-tree"]))?.trim() !== "true") {
    return [];
  }

  const ids = new Set<string>();
  const changed = await collectDiffPaths(gitCwd, prevHead);
  if (changed.size > 0) {
    const byRel = new Map<string, string>();
    const byAbs = new Map<string, string>();
    for (const node of Object.values(fileMap)) {
      byRel.set(node.id, node.id);
      byAbs.set(path.resolve(node.absPath), node.id);
      const rel = path.relative(gitCwd, node.absPath);
      if (rel && !rel.startsWith("..")) byRel.set(rel.split(path.sep).join("/"), node.id);
    }
    for (const p of changed) {
      const norm = p.split(path.sep).join("/");
      const id = byRel.get(norm) ?? byAbs.get(path.resolve(gitCwd, p));
      if (id) ids.add(id);
    }
  }
  for (const id of await staleBlameIds(gitCwd, fileMap, storedBlame)) ids.add(id);
  return [...ids].sort();
}
