/** Ссылки на значения: доступ, получатель и точная позиция имени члена. */
import { objectPath, refAccess, sameSpan, type AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { emit, type FactDraft } from "./fact-emission.ts";
import { isTaken } from "./taken.ts";

function memberReference(
  node: AstNode,
  parent: AstNode | undefined,
): Pick<FactDraft, "object" | "name_start" | "name_end"> | undefined {
  if (parent?.type !== "member_expression") return undefined;

  const property = parent.childForFieldName("property");

  if (!property || !sameSpan(node, property)) return undefined;

  const receiver = parent.childForFieldName("object");

  return {
    object: objectPath(receiver) ?? receiver?.text,
    name_start: node.startIndex,
    name_end: node.endIndex,
  };
}

export function visitReference(ctx: WalkContext, node: AstNode) {
  const start = node.startIndex;
  const end = node.endIndex;

  if (
    isTaken(
      ctx,
      node,
      start,
      end,
    )
  )
    return;

  emit(
    ctx,
    node,
    {
      role: "ref",
      name: ctx.source?.slice(start, end) ?? node.text,
      name_start: start,
      name_end: end,
      access: refAccess(node, ctx.astParent),
      ...memberReference(node, ctx.astParent),
    },
    start,
  );
}
