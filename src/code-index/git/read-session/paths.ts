/** Проекция общего снимка Git на файлы одного индексируемого корня. */
import { keepIndexPath } from "../../file-graph/index-path.ts";
import type { GitPaths } from "../git-changes.ts";
import { cachedRun, readHead, type Binding } from "./repository.ts";

type GitChange = { status: string; file: string };

function relativeId(file: string, prefix: string): string | undefined {
  return file.startsWith(prefix)
    ? file.slice(prefix.length) || undefined
    : undefined;
}

function listedFiles(
  repository: Binding["repository"],
  others: boolean,
): string[] | null {
  const args = others
    ? ["ls-files", "-z", "--others", "--exclude-standard"]
    : ["ls-files", "-z", "--cached"];

  const result = cachedRun(repository, args);

  return result?.code === 0 ? result.stdout.split("\0").filter(Boolean) : null;
}

function changes(
  repository: Binding["repository"],
  revisions: string[],
): GitChange[] | null {
  const result = cachedRun(repository, [
    "diff",
    "--name-status",
    "-z",
    "--no-renames",
    ...revisions,
    "--",
  ]);

  if (!result || result.code !== 0) return null;

  const fields = result.stdout.split("\0");
  const changed: GitChange[] = [];

  for (let index = 0; index + 1 < fields.length; index += 2) {
    changed.push({ status: fields[index]!, file: fields[index + 1]! });
  }

  return changed;
}

/** Объединяет отслеживаемые и новые файлы без копирования общих списков. */
export function readFiles(
  binding: Binding,
  extensions: readonly string[],
): string[] | null {
  const tracked = listedFiles(binding.repository, false);
  const others = listedFiles(binding.repository, true);

  if (!tracked || !others) return null;

  const files = new Set<string>();

  for (const listed of [tracked, others]) {
    for (const file of listed) {
      const id = relativeId(file, binding.prefix);

      if (id && keepIndexPath(id, extensions)) files.add(id);
    }
  }

  return [...files].sort();
}

/** Общий diff делится по границам корней; перенос между корнями даёт удаление и добавление. */
export function readPaths(
  binding: Binding,
  previousHead: string,
  extensions: readonly string[],
): GitPaths {
  const { repository, prefix } = binding;
  const head = readHead(repository);

  if (!head) return { ok: false, reason: "git rev-parse failed" };

  const committed =
    previousHead === head ? [] : changes(repository, [previousHead, head]);

  const work = changes(repository, [head]);
  const staged = changes(repository, ["--cached"]);
  const tracked = listedFiles(repository, false);
  const others = listedFiles(repository, true);

  if (!committed || !work || !staged || !tracked || !others) {
    return { ok: false, reason: "git diff failed" };
  }

  const touch = new Set<string>();
  const gone = new Set<string>();
  const commitDiff = new Set<string>();
  const present = new Set<string>();

  const consume = (rows: GitChange[], committed: boolean) => {
    for (const row of rows) {
      const id = relativeId(row.file, prefix);

      if (!id || !keepIndexPath(id, extensions)) continue;

      if (row.status === "D") {
        touch.delete(id);
        commitDiff.delete(id);
        gone.add(id);
      }

      else if (
        row.status === "A" ||
        row.status === "M" ||
        row.status === "T"
      ) {
        gone.delete(id);
        touch.add(id);

        if (committed) commitDiff.add(id);
      }
    }
  };

  consume(committed, true);
  consume(work, false);
  consume(staged, false);

  for (const file of tracked) {
    const id = relativeId(file, prefix);

    if (id && keepIndexPath(id, extensions)) present.add(id);
  }

  for (const file of others) {
    const id = relativeId(file, prefix);

    if (!id || !keepIndexPath(id, extensions)) continue;

    gone.delete(id);
    touch.add(id);
    present.add(id);
  }

  return {
    ok: true,
    list: {
      head,
      touch: [...touch],
      gone: [...gone],
      commitDiff: [...commitDiff],
      present,
    },
  };
}
