/** Наследование классов: type-ссылки и признак extends для методов. */
import { childOfType, type AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { emitType } from "./type-emission.ts";

export function walkHeritage(
  ctx: WalkContext,
  node: AstNode,
  inExtends: boolean,
): boolean {
  if (node.type === "type_arguments") return false;

  if (node.type === "extends_clause") {
    for (const child of node.namedChildren)
      walkHeritage(
        ctx,
        child,
        true,
      );

    return true;
  }

  if (node.type === "implements_clause") {
    for (const child of node.namedChildren)
      walkHeritage(
        ctx,
        child,
        false,
      );

    return false;
  }

  if (node.type === "generic_type") {
    const name = node.childForFieldName("name") ?? node.namedChildren[0];

    return name
      ? walkHeritage(
          ctx,
          name,
          inExtends,
        )
      : false;
  }

  if (
    node.type === "identifier" ||
    node.type === "type_identifier" ||
    node.type === "property_identifier"
  ) {
    emitType(ctx, node);

    return inExtends || node.parent?.type === "class_heritage";
  }

  let hasExtends = inExtends && node.type === "class_heritage";

  for (const child of node.namedChildren) {
    if (
      walkHeritage(
        ctx,
        child,
        inExtends,
      )
    )
      hasExtends = true;
  }

  return hasExtends;
}

export function visitClassHeritage(
  ctx: WalkContext,
  classNode: AstNode,
): boolean {
  const heritage = childOfType(classNode, "class_heritage");

  if (!heritage) return false;

  return walkHeritage(
    ctx,
    heritage,
    false,
  );
}
