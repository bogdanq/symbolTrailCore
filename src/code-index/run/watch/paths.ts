import * as fs from "node:fs";
import * as path from "node:path";
import {
  skipIndexDir,
  type IndexExclusions,
} from "../../file-graph/index-path.ts";

export type WatchRoot = {
  path: string;
  exclusions?: IndexExclusions;
};

export function watchPathExcluded(
  relative: string,
  exclusions: IndexExclusions | undefined,
  stat: () => fs.Stats | null | undefined,
): boolean {
  if (relative.split(path.sep).slice(0, -1).some(skipIndexDir)) return true;

  if (!exclusions) return false;

  const excludedFile = exclusions.matchesFile(relative);
  const excludedDirectory = exclusions.matchesDirectory(relative);

  if (excludedFile === excludedDirectory) return excludedFile;

  const info = stat();

  // При удалении тип неизвестен. Перепроверяем путь, если один из типов допустим.
  if (!info) return false;

  return info.isDirectory() ? excludedDirectory : excludedFile;
}

/** `child` лежит внутри `parent` либо совпадает с ним. */
export function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);

  return (
    relative === "" ||
    (!path.isAbsolute(relative) &&
      relative !== ".." &&
      !relative.startsWith(`..${path.sep}`))
  );
}

export function isResolutionConfigName(file: string): boolean {
  const name = path.basename(file);

  return (
    name === "package.json" ||
    name === "jsconfig.json" ||
    /^rspack\.(dev|config)\.[cm]?[jt]s$/i.test(name) ||
    /^tsconfig.*\.json$/i.test(name)
  );
}

/** Нет файла — нет записи. Прочие ошибки чтения не скрываем. */
export function readFileStat(file: string): fs.Stats | undefined {
  try {
    return fs.statSync(file);
  }

  catch (error: unknown) {
    if (missingPath(error)) return undefined;

    throw error;
  }
}

export function missingPath(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;

  const code = error.code;

  return code === "ENOENT" || code === "ENOTDIR";
}
