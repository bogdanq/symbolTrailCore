/** Свои export без from: function/const/default / type / interface и `export { foo }`. */
import type Parser from "tree-sitter";
import type { ExportSite } from "../../file-graph/types";
import { isFunctionOrClass, unwrap } from "./facts/walk/ast";
import {
  addDeclaratorBindings,
  exportDeclarationSyntax,
  localNameSites,
} from "./local-bindings";

export function exportSite(
  file: string,
  syntax: Parser.SyntaxNode,
): ExportSite {
  const value =
    syntax.parent?.type === "variable_declarator"
      ? syntax.parent.childForFieldName("value")
      : syntax;

  const target = isFunctionOrClass(value) ? unwrap(value) : syntax;

  return {
    file,
    line: syntax.startPosition.row + 1,
    offset: target?.startIndex ?? syntax.startIndex,
  };
}

/** Свои export без from: function/const/default и export { foo }. Origin пока этот файл. */
export function fillLocalExportNames(
  root: Parser.SyntaxNode,
  fileId: string,
  statements = root.descendantsOfType("export_statement"),
  specifiers?: Map<Parser.SyntaxNode, Parser.SyntaxNode[]>,
) {
  const exports: Record<string, ExportSite> = {};
  let locals: ReturnType<typeof localNameSites> | undefined;

  for (const node of statements) {
    if (node.childForFieldName("source")) continue;

    const declaration = exportDeclarationSyntax(node);

    const isDefault = node.children.some((child) => child.type === "default");

    if (declaration && !isDefault) {
      if (
        declaration.type === "variable_declaration" ||
        declaration.type === "lexical_declaration"
      ) {
        const names = new Map<string, Parser.SyntaxNode>();
        addDeclaratorBindings(declaration, names);

        for (const [text, name] of names) {
          exports[text] = exportSite(fileId, name);
        }
      }

      else {
        const name = declaration.childForFieldName("name");

        if (name) exports[name.text] = exportSite(fileId, name);
      }
    }

    if (isDefault) {
      const name = declaration?.childForFieldName("name");
      const value = unwrap(node.childForFieldName("value"));
      let target = name ?? declaration ?? value ?? node;

      if (!declaration && value?.type === "identifier") {
        locals ??= localNameSites(root);
        target = locals.get(value.text) ?? value;
      }

      exports.default = exportSite(fileId, target);
    }

    for (const spec of specifiers?.get(node) ??
      node.descendantsOfType("export_specifier")) {
      const name = spec.childForFieldName("name");
      const alias = spec.childForFieldName("alias");

      if (!name) continue;

      const local = name.text;
      const exported = alias?.text ?? local;
      locals ??= localNameSites(root);
      exports[exported] = exportSite(fileId, locals.get(local) ?? name);
    }
  }

  return exports;
}
