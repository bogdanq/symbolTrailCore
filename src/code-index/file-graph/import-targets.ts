/** Исходная строка импорта → уже разрешённая цель до объединения файловых рёбер. */
import type { FileGraphContext } from "./context.ts";

export type ResolvedImport = { to: string; repo?: string };

export type ImportTargets = ReadonlyMap<
  string,
  ReadonlyMap<string, ResolvedImport | null>
>;

/** Привязка живёт один проход построения и не попадает в сырой кэш или SQLite. */
export function bindResolvedImports(
  context: FileGraphContext,
  targets: ImportTargets,
): void {
  context.resolvedImports = targets;
}

export function resolvedImportsOf(
  context: FileGraphContext,
  fileId: string,
): ReadonlyMap<string, ResolvedImport | null> | undefined {
  return context.resolvedImports?.get(fileId);
}
