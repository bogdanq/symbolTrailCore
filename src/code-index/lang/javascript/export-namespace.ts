/** Имя пространства в `export * as name from`, отдельно от звёздочного экспорта. */
import type Parser from "tree-sitter";
import ts from "typescript";

export function exportNamespace(
  statement: Parser.SyntaxNode,
): { name: string; line: number } | undefined {
  const namespace = statement.namedChildren.find(
    (child) => child.type === "namespace_export",
  );

  const name = namespace?.namedChildren.find(
    (child) => child.type === "identifier" || child.type === "string",
  );

  if (!name) return undefined;

  let text = name.text;

  if (name.type === "string") {
    const scanner = ts.createScanner(
      ts.ScriptTarget.Latest,
      false,
      ts.LanguageVariant.Standard,
      text,
    );

    scanner.scan();
    text = scanner.getTokenValue();
  }

  return {
    name: text,
    line: name.startPosition.row + 1,
  };
}
