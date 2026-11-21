import { sameSpan, type AstNode } from "./nodes.ts";

/** Заголовок decl без тела — поле `signature`. */
export function signatureOf(node: AstNode, source?: string): string {
  const body =
    node.childForFieldName("body") ?? node.childForFieldName("value");

  if (!body) return source?.slice(node.startIndex, node.endIndex) ?? node.text;

  return source != null
    ? source.slice(node.startIndex, body.startIndex).trimEnd()
    : node.text.slice(0, body.startIndex - node.startIndex).trimEnd();
}

/** `span_start` decl: JSDoc `/**` перед узлом или `export_statement`; иначе `startIndex`. Не `/*` и не `//`. */
function jsdocStartBefore(node: AstNode): number | undefined {
  let start: number | undefined;
  let sib = node.previousSibling;

  while (sib && sib.type === "comment") {
    if (sib.text.startsWith("/**")) start = sib.startIndex;

    sib = sib.previousSibling;
  }

  return start;
}

export function declSpanStart(node: AstNode): number {
  let cur: AstNode | null = node;

  while (cur) {
    const start = jsdocStartBefore(cur);

    if (start != null) return start;

    const parent: AstNode | null = cur.parent;

    if (parent?.type !== "export_statement") break;

    cur = parent;
  }

  return node.startIndex;
}

export function refAccess(
  node: AstNode,
  parent = node.parent,
): "read" | "write" {
  if (!parent) return "read";

  const property =
    parent.type === "member_expression"
      ? parent.childForFieldName("property")
      : null;

  if (property && sameSpan(property, node)) {
    return refAccess(parent);
  }

  if (parent.type === "update_expression") return "write";

  if (
    parent.type === "assignment_expression" ||
    parent.type === "augmented_assignment_expression"
  ) {
    const left = parent.childForFieldName("left");

    if (left && sameSpan(left, node)) return "write";
  }

  return "read";
}
