/** Витрина экспортов файла из черновиков, без повторного чтения исходников. */
import type { ExportDraft } from "../lang/javascript/parse-module.ts";
import type { ExportSite, Node, ResolveFn } from "./types.ts";
import { resolveExportDrafts } from "./export-resolution.ts";

type ExportBag = { drafts: Map<string, ExportDraft>; resolved: boolean };

const bags = new WeakMap<object, ExportBag>();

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

/** Новое связывание черновиков инвалидирует и непустые старые витрины. */
export function bindExportDrafts(
  fileMap: object,
  drafts: Map<string, ExportDraft>,
): void {
  bags.set(fileMap, { drafts, resolved: false });
}

/** Первый вызов разрешает весь file-map, последующие читают готовую витрину. */
export function fillExports(
  fileMap: Record<string, Node>,
  fileId: string,
  resolve: ResolveFn,
  stack?: Set<string>,
): Record<string, ExportSite> {
  if (!fileMap[fileId]) return {};

  const bag = bags.get(fileMap);

  if (bag?.resolved) return fileMap[fileId]?.exports ?? {};

  const exports = applyExportDraft(
    fileMap,
    fileId,
    resolve,
    bag?.drafts ?? new Map(),
    stack,
  );

  if (bag) bag.resolved = true;

  return exports;
}
