import { readGitAncestors, readGitHead } from "../../../git/read-session.ts";
import type { ListedPaths, StoredBlame } from "./model.ts";

function isZeroSha(sha: string): boolean {
  return /^0+$/.test(sha);
}

/** Один `rev-list`: sha нет в предках HEAD — id устарел. Команда не вышла — все такие id устарели. */
function staleBlame(
  cwd: string,
  alive: ReadonlySet<string>,
  storedBlame: readonly { file: string; sha: string }[] | undefined,
): string[] {
  if (!storedBlame?.length) return [];

  const filesBySha = new Map<string, Set<string>>();

  for (const row of storedBlame) {
    if (!alive.has(row.file) || !row.sha || isZeroSha(row.sha)) continue;

    const files = filesBySha.get(row.sha) ?? new Set<string>();

    files.add(row.file);
    filesBySha.set(row.sha, files);
  }

  if (filesBySha.size === 0) return [];

  const ancestors = readGitAncestors(cwd);
  const ids = new Set<string>();

  for (const [sha, files] of filesBySha) {
    if (ancestors?.has(sha)) continue;

    for (const id of files) ids.add(id);
  }

  return [...ids];
}

export function blameChanges(
  options: {
    root: string;
    list: ListedPaths;
    stored: StoredBlame;
    collect: boolean;
  },
  alive: ReadonlySet<string>,
  gone: ReadonlySet<string>,
): Set<string> {
  const { root, list, stored, collect } = options;

  const blame = new Set(
    collect
      ? staleBlame(
          root,
          alive,
          stored,
        )
      : [],
  );

  if (collect && (list.head || readGitHead(root))) {
    const covered = new Set(stored?.map((row) => row.file) ?? []);

    for (const id of list.present) {
      if (!gone.has(id) && !covered.has(id)) blame.add(id);
    }
  }

  return blame;
}
