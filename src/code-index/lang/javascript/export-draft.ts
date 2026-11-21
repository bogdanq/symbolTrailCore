/** Черновик витрины экспортов: локальные имена, import-binding и реэкспорты. */
import type Parser from "tree-sitter";
import type { ExportSite } from "../../file-graph/types.ts";
import { collectImportBindings } from "./import-bindings.ts";
import { unwrap } from "./facts/walk/ast.ts";
import { fillLocalExportNames } from "./local-exports.ts";
import { stripQuotes } from "./strip-quotes.ts";
import type { ModuleNodes } from "./module-nodes.ts";
import { exportNamespace } from "./export-namespace.ts";

type DraftBinding = {
  local: string;
  source: string;
  importedName: string;
};

type NamedExportDraft = {
  local: string;
  exported: string;
  line: number;
};

type FromExportDraft = {
  source: string;
  star: boolean;
  namespace?: { name: string; line: number };
  specs: { imported: string; exported: string; line: number }[];
};

/** Сериализуемая витрина без resolve: локальные имена и реэкспорты. */
export type ExportDraft = {
  local: Record<string, ExportSite>;
  bindings: DraftBinding[];
  named: NamedExportDraft[];
  from: FromExportDraft[];
};

export function emptyDraft(): ExportDraft {
  return { local: {}, bindings: [], named: [], from: [] };
}

function specifierLine(spec: Parser.SyntaxNode): number {
  const alias = spec.childForFieldName("alias");
  const name = spec.childForFieldName("name");

  return (alias ?? name ?? spec).startPosition.row + 1;
}

/** Черновик витрины с того же дерева, что импорты и факты. */
export function exportDraftFromRoot(
  root: Parser.SyntaxNode,
  fileId: string,
  nodes?: Pick<
    ModuleNodes,
    "imports" | "exports" | "specifiers" | "importClauses"
  >,
): ExportDraft {
  const local = fillLocalExportNames(
    root,
    fileId,
    nodes?.exports,
    nodes?.specifiers,
  );

  const importedBindings = collectImportBindings(
    root,
    nodes?.imports,
    nodes?.importClauses,
  );

  const bindings: DraftBinding[] = [];

  for (const [localName, binding] of importedBindings) {
    bindings.push({
      local: localName,
      source: binding.source,
      importedName: binding.importedName,
    });
  }

  const named: NamedExportDraft[] = [];
  const from: FromExportDraft[] = [];

  for (const stmt of nodes?.exports ??
    root.descendantsOfType("export_statement")) {
    const sourceNode = stmt.childForFieldName("source");

    if (!sourceNode) {
      const value = unwrap(stmt.childForFieldName("value"));

      if (
        value?.type === "identifier" &&
        stmt.children.some((child) => child.type === "default") &&
        importedBindings.has(value.text)
      ) {
        named.push({
          local: value.text,
          exported: "default",
          line: value.startPosition.row + 1,
        });
      }

      for (const spec of nodes?.specifiers.get(stmt) ??
        stmt.descendantsOfType("export_specifier")) {
        const name = spec.childForFieldName("name");
        const alias = spec.childForFieldName("alias");

        if (!name) continue;

        named.push({
          local: name.text,
          exported: alias?.text ?? name.text,
          line: specifierLine(spec),
        });
      }

      continue;
    }

    const specs: FromExportDraft["specs"] = [];
    const namespace = exportNamespace(stmt);

    const star =
      !namespace && stmt.children.some((child) => child.type === "*");

    if (!star && !namespace) {
      for (const spec of nodes?.specifiers.get(stmt) ??
        stmt.descendantsOfType("export_specifier")) {
        const name = spec.childForFieldName("name");
        const alias = spec.childForFieldName("alias");

        if (!name) continue;

        specs.push({
          imported: name.text,
          exported: alias?.text ?? name.text,
          line: specifierLine(spec),
        });
      }
    }

    from.push({
      source: stripQuotes(sourceNode.text),
      star,
      ...(namespace ? { namespace } : {}),
      specs,
    });
  }

  return { local, bindings, named, from };
}
