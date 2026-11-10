/** Узлы одного AST для совместного разбора импортов и витрины экспортов. */
import type Parser from "tree-sitter";
import type { ImportClauseCache } from "./import-clause.ts";
import { moduleCaptures } from "./parser.ts";

export type ModuleNodes = {
  imports: Parser.SyntaxNode[];
  exports: Parser.SyntaxNode[];
  calls: Parser.SyntaxNode[];
  specifiers: Map<Parser.SyntaxNode, Parser.SyntaxNode[]>;
  importClauses: ImportClauseCache;
  ambient: boolean;
};

export function collectModuleNodes(
  fileId: string,
  root: Parser.SyntaxNode,
  code: string,
): ModuleNodes {
  const nodes: ModuleNodes = {
    imports: [],
    exports: [],
    calls: [],
    specifiers: new Map(),
    importClauses: new Map(),
    ambient: false,
  };

  const ancestors: { end: number; specifiers: Parser.SyntaxNode[] }[] = [];

  for (const { name, node } of moduleCaptures(
    fileId,
    root,
    code,
  )) {
    if (name === "import") nodes.imports.push(node);

    else if (name === "call") nodes.calls.push(node);

    else if (name === "ambient") nodes.ambient = true;

    else {
      const start = node.startIndex;

      while (
        ancestors.length &&
        ancestors[ancestors.length - 1]!.end <= start
      ) {
        ancestors.pop();
      }

      if (name === "export") {
        const specifiers: Parser.SyntaxNode[] = [];
        nodes.exports.push(node);
        nodes.specifiers.set(node, specifiers);
        ancestors.push({ end: node.endIndex, specifiers });
      }

      else {
        for (const ancestor of ancestors) ancestor.specifiers.push(node);
      }
    }
  }

  return nodes;
}
