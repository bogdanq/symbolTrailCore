/** Один parseFile: синтаксические узлы, импорты, факты и витрина экспортов. */
import { factsFromRoot } from "./facts/extract.ts";
import type { Fact } from "../../fact-graph/model/types.ts";
import type { RawImport } from "../../file-graph/types.ts";
import { importsFromRoot } from "./extract-imports.ts";
import {
  emptyDraft,
  exportDraftFromRoot,
  type ExportDraft,
} from "./export-draft.ts";
import { collectModuleNodes } from "./module-nodes.ts";
import { parseFile } from "./parser.ts";
import type { BindingScopes } from "./binding-scopes.ts";

export { emptyDraft, exportDraftFromRoot } from "./export-draft.ts";

export type {
  DraftBinding,
  NamedExportDraft,
  FromExportDraft,
  ExportDraft,
} from "./export-draft.ts";

export type ModuleParse = {
  imports: RawImport[];
  facts: Fact[];
  draft: ExportDraft;
  /** Области локальных имён из того же AST, отдельно от фактов графа. */
  scopes?: BindingScopes;
  /** Скрипт или ambient-объявление может менять разрешение без import-рёбер. */
  affectsGlobalScope?: boolean;
};

/** Один `parseFile`. `fileId` — id file-map, по нему же выбирается язык парсера. */
export function parseModule(code: string, fileId: string): ModuleParse {
  const root = parseFile(fileId, code);

  if (!root) return { imports: [], facts: [], draft: emptyDraft() };

  const nodes = collectModuleNodes(
    fileId,
    root,
    code,
  );

  const { facts, scopes } = factsFromRoot(
    root,
    fileId,
    code,
    nodes.importClauses,
  );

  return {
    imports: importsFromRoot(root, nodes),
    facts,
    scopes,
    draft: exportDraftFromRoot(
      root,
      fileId,
      nodes,
    ),
    affectsGlobalScope:
      !root.namedChildren.some(
        (node) =>
          node.type === "import_statement" || node.type === "export_statement",
      ) || nodes.ambient,
  };
}
