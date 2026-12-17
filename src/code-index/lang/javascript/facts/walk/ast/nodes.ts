import type Parser from "tree-sitter";
import { CLASS_NODES, FUNCTION_NODES } from "./kinds.ts";

export type AstNode = Parser.SyntaxNode;

export function sameSpan(a: AstNode, b: AstNode): boolean {
  return a.startIndex === b.startIndex && a.endIndex === b.endIndex;
}

export function childOfType(node: AstNode, type: string): AstNode | undefined {
  return node.namedChildren.find((c) => c.type === type);
}

export function unwrap(node: AstNode | null | undefined): AstNode | null {
  let cur = node ?? null;

  while (cur) {
    if (cur.type === "parenthesized_expression") {
      cur = cur.namedChildren.find((child) => child.type !== "comment") ?? null;
      continue;
    }

    if (
      cur.type === "as_expression" ||
      cur.type === "satisfies_expression" ||
      cur.type === "non_null_expression"
    ) {
      cur = cur.namedChildren[0] ?? null;
      continue;
    }

    if (cur.type === "type_assertion") {
      cur = cur.namedChildren.find((c) => c.type !== "type_arguments") ?? null;
      continue;
    }

    if (cur.type === "instantiation_expression") {
      cur = cur.childForFieldName("function") ?? cur.namedChildren[0] ?? null;
      continue;
    }

    break;
  }

  return cur;
}

export function isFunctionOrClass(node: AstNode | null): boolean {
  if (!node) return false;

  const cur = unwrap(node);

  return !!cur && (FUNCTION_NODES.has(cur.type) || CLASS_NODES.has(cur.type));
}
