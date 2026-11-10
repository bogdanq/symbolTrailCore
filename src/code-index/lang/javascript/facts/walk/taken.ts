/** Диапазоны идентификаторов, уже представленных decl/call/type-фактами. */
import { unwrap, type AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";

export function takeIdent(ctx: WalkContext, node: AstNode | null | undefined) {
  if (!node) return;

  takeSpan(
    ctx,
    node.startIndex,
    node.endIndex,
  );
}

/** Диапазон уже известен из call/type: не запрашиваем его повторно у native AST. */
export function takeSpan(ctx: WalkContext, start: number, end: number) {
  const previous = ctx.taken.get(start);

  if (previous == null) ctx.taken.set(start, end);

  else if (typeof previous === "number") {
    if (previous !== end) ctx.taken.set(start, new Set([previous, end]));
  }

  else previous.add(end);
}

export function isTaken(
  ctx: WalkContext,
  node: AstNode,
  start = node.startIndex,
  finish?: number,
): boolean {
  const end = ctx.taken.get(start);

  return typeof end === "number"
    ? end === (finish ?? node.endIndex)
    : (end?.has(finish ?? node.endIndex) ?? false);
}

export function takeCalleeIdent(ctx: WalkContext, fn: AstNode | null) {
  const cur = unwrap(fn);

  if (!cur) return;

  if (
    cur.type === "identifier" ||
    cur.type === "jsx_identifier" ||
    cur.type === "super" ||
    cur.type === "property_identifier" ||
    cur.type === "private_property_identifier"
  ) {
    takeIdent(ctx, cur);

    return;
  }

  if (
    cur.type === "member_expression" ||
    cur.type === "jsx_member_expression"
  ) {
    takeIdent(ctx, cur.childForFieldName("property"));
  }
}
