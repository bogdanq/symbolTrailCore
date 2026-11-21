/** Компоненты, intrinsic-теги и значения JSX-атрибутов. */
import {
  calleeOf,
  collectJsxArgs,
  isIntrinsicJsx,
  memberName,
  type AstNode,
} from "./ast.ts";
import { visitChildren, withJsxAttr, type WalkContext } from "./context.ts";
import { emit } from "./fact-emission.ts";
import { takeCalleeIdent } from "./taken.ts";
import { emitPropertyKey } from "./property-keys.ts";

const JSX_ATTRIBUTE_NAMES = new Set([
  "property_identifier",
  "jsx_identifier",
  "jsx_namespace_name",
]);

export function visitJsxTag(ctx: WalkContext, node: AstNode) {
  const nameNode = node.childForFieldName("name");
  const info = nameNode ? calleeOf(nameNode) : null;

  if (info) {
    const intrinsic = !info.object && isIntrinsicJsx(info.name);

    emit(
      ctx,
      nameNode ?? node,
      {
        role: intrinsic ? "ref" : "call",
        name: info.name,
        name_start: info.node.startIndex,
        name_end: info.node.endIndex,
        ...(!intrinsic && {
          call_start: node.startIndex,
          call_end: node.endIndex,
        }),
        object: info.object,
        access: intrinsic ? "read" : undefined,
        args: intrinsic ? undefined : collectJsxArgs(node),
      },
    );

    takeCalleeIdent(ctx, nameNode);
  }

  visitChildren(ctx, node);
}

export function visitJsxAttribute(ctx: WalkContext, node: AstNode) {
  const nameNode = node.namedChildren.find((child) =>
    JSX_ATTRIBUTE_NAMES.has(child.type),
  );

  const name = nameNode ? (memberName(nameNode) ?? nameNode.text) : undefined;

  emitPropertyKey(ctx, nameNode);

  for (const child of node.namedChildren) {
    if (JSX_ATTRIBUTE_NAMES.has(child.type)) continue;

    if (name)
      withJsxAttr(
        ctx,
        name,
        () => ctx.visit(child, node),
      );

    else ctx.visit(child, node);
  }
}

export function visitJsxClosing(ctx: WalkContext, node: AstNode) {
  const nameNode = node.childForFieldName("name");

  if (nameNode) takeCalleeIdent(ctx, nameNode);
}
