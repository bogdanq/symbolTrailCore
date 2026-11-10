/** Витрина экспортов файла: черновик одного прохода + resolve. Файл не читает. */
import * as path from "path";
import type { ExportDraft } from "../lang/javascript/parse-module.ts";
import type { ExportSite, Node, ResolveFn } from "./types";

function site(file: string, line: number): ExportSite {
  return { file, line };
}

type ExportTraversal = {
  completed: Map<string, Record<string, ExportSite>>;
  cyclic: Set<string>;
};

/** Рекурсия по реэкспортам. Уже заполненный `node.exports` не пересчитывается. */
export function applyExportDraft(
  fileMap: Record<string, Node>,
  fileId: string,
  resolve: ResolveFn,
  drafts: Map<string, ExportDraft>,
  stack: Set<string> = new Set(),
  traversal: ExportTraversal = { completed: new Map(), cyclic: new Set() },
): Record<string, ExportSite> {
  const node = fileMap[fileId];

  if (!node) return {};

  if (stack.has(fileId)) {
    // Пустой результат из цикла может дополниться после завершения его соседей.
    for (const id of stack) traversal.cyclic.add(id);

    return {};
  }

  if (traversal.completed.get(fileId) === node.exports) return node.exports;

  if (Object.keys(node.exports).length > 0) {
    traversal.completed.set(fileId, node.exports);

    return node.exports;
  }

  stack.add(fileId);
  const draft = drafts.get(fileId);

  if (!draft) {
    node.exports = {};
    traversal.completed.set(fileId, node.exports);
    stack.delete(fileId);

    return node.exports;
  }

  const exports: Record<string, ExportSite> = { ...draft.local };
  const importerDir = path.dirname(node.absPath);
  const bindings = new Map(draft.bindings.map((b) => [b.local, b]));

  for (const spec of draft.named) {
    const binding = bindings.get(spec.local);

    if (!binding) continue;

    const to = resolve(
      importerDir,
      binding.source,
      node.absPath,
    );

    if (!to) continue;

    if (binding.importedName === "*") {
      exports[spec.exported] = site(to, spec.line);
    }

    else {
      const fromFile = applyExportDraft(
        fileMap,
        to,
        resolve,
        drafts,
        stack,
        traversal,
      );

      exports[spec.exported] =
        fromFile[binding.importedName] ?? site(to, spec.line);
    }
  }

  for (const clause of draft.from) {
    const to = resolve(
      importerDir,
      clause.source,
      node.absPath,
    );

    if (!to) continue;

    const fromFile = applyExportDraft(
      fileMap,
      to,
      resolve,
      drafts,
      stack,
      traversal,
    );

    if (clause.star) {
      for (const [name, target] of Object.entries(fromFile)) {
        if (name !== "default") exports[name] = target;
      }

      continue;
    }

    for (const spec of clause.specs) {
      exports[spec.exported] = fromFile[spec.imported] ?? site(to, spec.line);
    }
  }

  node.exports = exports;

  if (!traversal.cyclic.has(fileId)) traversal.completed.set(fileId, exports);

  stack.delete(fileId);

  return exports;
}

const bags = new WeakMap<
  object,
  { drafts: Map<string, ExportDraft>; traversal: ExportTraversal }
>();

/** Черновики этого file-map. `fillExports` читает их и файл не открывает. */
export function bindExportDrafts(
  fileMap: object,
  drafts: Map<string, ExportDraft>,
): void {
  bags.set(fileMap, {
    drafts,
    traversal: { completed: new Map(), cyclic: new Set() },
  });
}

/** Полная витрина файла. Черновики кладёт сборка графа до вызова; без них витрина пустая. */
export function fillExports(
  fileMap: Record<string, Node>,
  fileId: string,
  resolve: ResolveFn,
  stack: Set<string> = new Set(),
): Record<string, ExportSite> {
  const bag = bags.get(fileMap);

  return applyExportDraft(
    fileMap,
    fileId,
    resolve,
    bag?.drafts ?? new Map(),
    stack,
    bag?.traversal,
  );
}
