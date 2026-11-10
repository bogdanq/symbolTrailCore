/** Резолв `from "..."` → id вершины файлового графа (или null: пакет, css). */
import * as path from "path";
import { existingModule } from "./existing-module.ts";
import type { Node } from "./types.ts";

/** Один набор путей/правил на сборку; в следующем watch-прогоне кэш создаётся заново. */
export function memoizeResolve<T>(
  resolveImport: (
    importerDir: string,
    source: string,
    importerFile?: string,
  ) => T,
): (importerDir: string, source: string, importerFile?: string) => T {
  const directories = new Map<string, Map<string, T>>();

  return (importerDir, source, importerFile) => {
    const identity = importerFile ?? importerDir;
    let sources = directories.get(identity);

    if (!sources) {
      sources = new Map();
      directories.set(identity, sources);
    }

    if (sources.has(source)) return sources.get(source)!;

    const hit = resolveImport(
      importerDir,
      source,
      importerFile,
    );

    sources.set(source, hit);

    return hit;
  };
}

export function createImportResolver(
  fileMap: Record<string, Node>,
  extraResolve: (
    importerDir: string,
    source: string,
    importerFile?: string,
  ) => string[],
  extensions: string[],
  indexFiles: string[],
  projectRoot: string,
): (
  importerDir: string,
  source: string,
  importerFile?: string,
) => string | null {
  const byAbsolutePath = new Map<string, string>();

  for (const node of Object.values(fileMap)) {
    if (!byAbsolutePath.has(node.absPath))
      byAbsolutePath.set(node.absPath, node.id);
  }

  return memoizeResolve((importerDir, source, importerFile) =>
    resolve(
      importerDir,
      source,
      fileMap,
      extraResolve,
      extensions,
      indexFiles,
      projectRoot,
      byAbsolutePath,
      importerFile,
    ),
  );
}

/** Строка from "..." → id вершины или null (пакеты, css, неизвестный алиас). */
export function resolve(
  importerDir: string,
  source: string,
  fileMap: Record<string, Node>,
  extraResolve: (
    importerDir: string,
    source: string,
    importerFile?: string,
  ) => string[],
  extensions: string[],
  indexFiles: string[],
  projectRoot: string,
  byAbsolutePath?: ReadonlyMap<string, string>,
  importerFile?: string,
) {
  const isRelative = source.startsWith(".") || source.startsWith("/");

  const candidates = isRelative
    ? [path.resolve(importerDir, source)]
    : extraResolve(
        importerDir,
        source,
        importerFile,
      );

  for (const base of candidates) {
    const abs = existingModule(
      base,
      extensions,
      indexFiles,
    );

    if (!abs) continue;

    const id = path.relative(projectRoot, abs);

    if (fileMap[id]) return id;

    if (byAbsolutePath) {
      const hit = byAbsolutePath.get(abs);

      if (hit) return hit;

      continue;
    }

    for (const node of Object.values(fileMap)) {
      if (node.absPath === abs) return node.id;
    }
  }

  return null;
}
