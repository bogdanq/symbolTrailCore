/** Области имён generic-параметров, mapped types и infer без зависимости от диспетчера обхода. */
import { childOfType, sameSpan, signatureOf, type AstNode } from "./ast.ts";
import type { VisitFn, WalkContext } from "./context.ts";
import { emitDecl } from "./fact-emission.ts";
import { takeIdent } from "./taken.ts";

function walkTypeChildren(
  ctx: WalkContext,
  node: AstNode,
  name: AstNode | null | undefined,
  walk: VisitFn,
): void {
  for (const child of node.namedChildren) {
    if (name && sameSpan(child, name)) continue;

    walk(ctx, child);
  }
}

export function walkTypeParameter(
  ctx: WalkContext,
  node: AstNode,
  walk: VisitFn,
) {
  const name = node.childForFieldName("name") ?? node.namedChildren[0];

  if (name) {
    emitDecl(
      ctx,
      node,
      name,
      {
        name: name.text,
        declKind: "type-parameter",
        signature: signatureOf(node, ctx.source),
      },
    );
  }

  walkTypeChildren(
    ctx,
    node,
    name,
    walk,
  );
}

export function walkMappedType(ctx: WalkContext, node: AstNode, walk: VisitFn) {
  const name = node.childForFieldName("name");
  const source = node.childForFieldName("type");
  const owner = node.parent;

  if (name) {
    takeIdent(ctx, name);

    if (source && owner)
      ctx.unindexedBindings.push({
        name: name.text,
        start: source.endIndex,
        end: owner.endIndex,
        space: "type",
      });
  }

  walkTypeChildren(
    ctx,
    node,
    name,
    walk,
  );
}

export function walkInferType(ctx: WalkContext, node: AstNode, walk: VisitFn) {
  const name = childOfType(node, "type_identifier");

  if (name) {
    takeIdent(ctx, name);

    let owner = node.parent;

    while (owner && owner.type !== "conditional_type") owner = owner.parent;

    const right = owner?.childForFieldName("right");
    const consequence = owner?.childForFieldName("consequence");

    if (
      right &&
      consequence &&
      right.startIndex <= node.startIndex &&
      node.endIndex <= right.endIndex
    )
      ctx.unindexedBindings.push({
        name: name.text,
        start: consequence.startIndex,
        end: consequence.endIndex,
        space: "type",
      });
  }

  walkTypeChildren(
    ctx,
    node,
    name,
    walk,
  );
}
