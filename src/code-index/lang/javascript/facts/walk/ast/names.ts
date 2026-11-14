import { sameSpan, unwrap, type AstNode } from "./nodes.ts";

export function assignedThisMember(
  node: AstNode,
  parent = node.parent,
): AstNode | undefined {
  while (parent && parent.type !== "assignment_expression") {
    const value = unwrap(parent);

    if (!value || !sameSpan(value, node)) return undefined;

    parent = parent.parent;
  }

  if (parent?.type !== "assignment_expression") return undefined;

  const value = unwrap(parent.childForFieldName("right"));
  const left = parent.childForFieldName("left");

  if (
    !value ||
    !sameSpan(value, node) ||
    left?.type !== "member_expression" ||
    left.childForFieldName("object")?.type !== "this"
  )
    return undefined;

  const property = left.childForFieldName("property");

  return property && memberName(property) ? property : undefined;
}

export function assignedName(
  node: AstNode,
  parent = node.parent,
): string | undefined {
  while (parent) {
    const value = unwrap(parent);

    if (!value || !sameSpan(value, node)) break;

    parent = parent.parent;
  }

  if (!parent) return undefined;

  if (parent.type === "variable_declarator") {
    const value = unwrap(parent.childForFieldName("value"));

    if (value && sameSpan(value, node)) {
      const name = parent.childForFieldName("name");

      return name?.type === "identifier" ? name.text : undefined;
    }
  }

  if (parent.type === "pair") {
    const value = unwrap(parent.childForFieldName("value"));

    if (value && sameSpan(value, node))
      return parent.childForFieldName("key")?.text;
  }

  if (
    parent.type === "field_definition" ||
    parent.type === "public_field_definition"
  ) {
    const value = unwrap(parent.childForFieldName("value"));

    if (value && sameSpan(value, node)) {
      return (
        parent.childForFieldName("property")?.text ??
        parent.childForFieldName("name")?.text
      );
    }
  }

  return assignedThisMember(node, parent)?.text;
}

export function memberName(
  node: AstNode | null | undefined,
): string | undefined {
  if (!node) return undefined;

  if (
    node.type === "property_identifier" ||
    node.type === "private_property_identifier" ||
    node.type === "identifier" ||
    node.type === "jsx_identifier"
  ) {
    return node.text;
  }

  return undefined;
}
