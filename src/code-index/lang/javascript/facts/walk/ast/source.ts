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

const TARGET_FIELDS = new Map([
  ["member_expression", "property"],
  ["pair_pattern", "value"],
  ["assignment_pattern", "left"],
  ["object_assignment_pattern", "left"],
]);

const TARGET_WRAPPERS = new Set([
  "array_pattern",
  "object_pattern",
  "rest_pattern",
  "parenthesized_expression",
  "non_null_expression",
  "as_expression",
  "type_assertion",
  "satisfies_expression",
]);

export function refAccess(
  node: AstNode,
  parent = node.parent,
): "read" | "write" {
  // Ключ, получатель и значение по умолчанию остаются чтениями внутри левой части.
  while (parent) {
    const field = TARGET_FIELDS.get(parent.type);

    if (field) {
      const target = parent.childForFieldName(field);

      if (!target || !sameSpan(target, node)) return "read";
    }

    else if (!TARGET_WRAPPERS.has(parent.type)) break;

    node = parent;
    parent = node.parent;
  }

  if (!parent) return "read";

  if (parent.type === "update_expression") return "write";

  if (
    parent.type === "assignment_expression" ||
    parent.type === "augmented_assignment_expression" ||
    parent.type === "for_in_statement"
  ) {
    const left = parent.childForFieldName("left");

    if (left && sameSpan(left, node)) return "write";
  }

  return "read";
}
