/** Исходная строка импорта → уже разрешённая цель до объединения файловых рёбер. */
import type { Node } from "./types.ts";

export type ResolvedImport = { to: string; repo?: string };

type ImportTargets = ReadonlyMap<
  string,
  ReadonlyMap<string, ResolvedImport | null>
>;

const targetsByMap = new WeakMap<object, ImportTargets>();

/** Привязка живёт один проход построения и не попадает в сырой кэш или SQLite. */
export function bindResolvedImports(
  fileMap: Record<string, Node>,
  targets: ImportTargets,
): void {
  targetsByMap.set(fileMap, targets);
}

export function resolvedImportsOf(
  fileMap: Record<string, Node>,
  fileId: string,
): ReadonlyMap<string, ResolvedImport | null> | undefined {
  return targetsByMap.get(fileMap)?.get(fileId);
}
