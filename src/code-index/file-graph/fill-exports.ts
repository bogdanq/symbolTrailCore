/** Витрина экспортов файла из черновиков, без повторного чтения исходников. */
import type { ExportDraft } from "../lang/javascript/parse-module.ts";
import type { ExportSite, Node, ResolveFn } from "./types.ts";
import { resolveExportDrafts } from "./export-resolution.ts";

export type ExportContext = {
  drafts: Map<string, ExportDraft>;
  resolved: boolean;
};

export function createExportContext(
  drafts: Map<string, ExportDraft>,
): ExportContext {
  return { drafts, resolved: false };
}

/** Пересчитывает витрины до стабилизации, включая циклические реэкспорты. */
export function applyExportDraft(
  fileMap: Record<string, Node>,
  fileId: string,
  resolve: ResolveFn,
  drafts: Map<string, ExportDraft>,
  _stack?: Set<string>,
): Record<string, ExportSite> {
  if (!fileMap[fileId]) return {};

  resolveExportDrafts(
    fileMap,
    drafts,
    resolve,
  );

  return fileMap[fileId]!.exports;
}

/** Первый вызов разрешает весь file-map, последующие читают готовую витрину. */
export function fillExports(
  fileMap: Record<string, Node>,
  fileId: string,
  resolve: ResolveFn,
  context?: ExportContext,
): Record<string, ExportSite> {
  if (!fileMap[fileId]) return {};

  const bag = context;

  if (bag?.resolved) return fileMap[fileId]?.exports ?? {};

  const exports = applyExportDraft(
    fileMap,
    fileId,
    resolve,
    bag?.drafts ?? new Map(),
    undefined,
  );

  if (bag) bag.resolved = true;

  return exports;
}
