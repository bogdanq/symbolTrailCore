/** Синтаксические границы значения и точный владелец его члена. */
import type { Fact } from "../../../../fact-graph/model/types.ts";
import { assignedThisMember, sameSpan, unwrap, type AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";

export function isStaticMember(node: AstNode): boolean {
  return node.children.some((child) => child.type === "static");
}

export function valueContainer(
  node: AstNode,
  parent = node.parent,
): AstNode | null {
  while (parent) {
    const value = unwrap(parent);

    if (!value || !sameSpan(value, node)) return parent;

    parent = parent.parent;
  }

  return null;
}

export function memberOwner(ctx: WalkContext, node: AstNode): Fact | undefined {
  if (assignedThisMember(node, ctx.astParent)) return ctx.thisDeclaration;

  const container = valueContainer(node, ctx.astParent);

  if (node.type === "method_definition") {
    if (container?.type === "class_body") return ctx.classDeclaration;

    if (container?.type === "object")
      return ctx.objectDeclarations.get(container.startIndex);
  }

  if (
    container?.type === "field_definition" ||
    container?.type === "public_field_definition"
  )
    return ctx.classDeclaration;

  if (container?.type === "pair" && container.parent?.type === "object")
    return ctx.objectDeclarations.get(container.parent.startIndex);

  return undefined;
}
