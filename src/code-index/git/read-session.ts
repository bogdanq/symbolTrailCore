/** Один снимок Git на сборку: соседние корни делят команды одного рабочего дерева. */
import { AsyncLocalStorage } from "node:async_hooks";
import { runGit } from "./git-run.ts";
import type { GitPaths } from "./git-changes.ts";
import { readFiles, readPaths } from "./read-session/paths.ts";
import {
  cachedRun,
  GitReadSession,
  readHead,
} from "./read-session/repository.ts";

const ANCESTORS_MAX_BUFFER = 64 * 1024 * 1024;
const sessions = new AsyncLocalStorage<GitReadSession>();

/** Вложенная сборка получает собственный снимок; параллельные сборки изолированы. */
export function withGitReadSession<T>(run: () => T): T {
  return sessions.run(new GitReadSession(), run);
}

/** Без сессии остаётся обычное чтение; неудачный HEAD не превращается в пустой SHA. */
export function readGitHead(cwd: string): string | null {
  const binding = sessions.getStore()?.binding(cwd);

  if (binding) return readHead(binding.repository);

  const result = runGit(cwd, ["rev-parse", "HEAD"]);

  return result?.code === 0 ? result.stdout.trim() || null : null;
}

/** Недоступная история означает неизвестный набор предков, а не пустую историю. */
export function readGitAncestors(cwd: string): ReadonlySet<string> | null {
  const binding = sessions.getStore()?.binding(cwd);

  if (binding) {
    const repository = binding.repository;

    if (repository.ancestors !== undefined) return repository.ancestors;

    const head = readHead(repository);

    const result = head
      ? cachedRun(
          repository,
          ["rev-list", head],
          ANCESTORS_MAX_BUFFER,
        )
      : null;

    repository.ancestors =
      result?.code === 0 ? new Set(result.stdout.split("\n")) : null;

    return repository.ancestors;
  }

  const result = runGit(
    cwd,
    ["rev-list", "HEAD"],
    ANCESTORS_MAX_BUFFER,
  );

  return result?.code === 0 ? new Set(result.stdout.split("\n")) : null;
}

/** Вне общей сессии вызывающий сохраняет прежний резервный путь. */
export function sharedGitFiles(
  cwd: string,
  extensions: readonly string[],
): string[] | null | undefined {
  const binding = sessions.getStore()?.binding(cwd);

  return binding ? readFiles(binding, extensions) : undefined;
}

/** Общий diff делится по границам корней; перенос между корнями даёт удаление и добавление. */
export function sharedGitPaths(
  cwd: string,
  previousHead: string,
  extensions: readonly string[],
): GitPaths | undefined {
  const binding = sessions.getStore()?.binding(cwd);

  return binding
    ? readPaths(
        binding,
        previousHead,
        extensions,
      )
    : undefined;
}
