/** Объектные значения, их свойства и привязка инициализаторов к объявлениям. */
import type { Fact } from "../../../../fact-graph/model/types.ts";
import {
  isFunctionOrClass,
  memberName,
  sameSpan,
  unwrap,
  type AstNode,
} from "./ast.ts";
import { visitChildren, type WalkContext } from "./context.ts";
import { emit, emitDecl } from "./fact-emission.ts";
import { valueContainer } from "./member-ownership.ts";
import { takeIdent } from "./taken.ts";
import { visitReference } from "./value-references.ts";
import { emitPropertyKey } from "./property-keys.ts";

export function visitShorthand(ctx: WalkContext, node: AstNode) {
  const owner =
    node.parent?.type === "object"
      ? ctx.objectDeclarations.get(node.parent.startIndex)
      : undefined;

  if (!owner) {
    visitReference(ctx, node);
    emitPropertyKey(ctx, node);

    return;
  }

  emit(
    ctx,
    node,
    {
      role: "decl",
      name: node.text,
      declKind: "variable",
      declarationOwner: owner,
    },
  );

  visitReference(ctx, node);
  emitPropertyKey(ctx, node);

  takeIdent(ctx, node);
}

export function visitPatternShorthand(ctx: WalkContext, node: AstNode) {
  visitReference(ctx, node);
  emitPropertyKey(ctx, node);
}

function isReturnedObject(ctx: WalkContext, node: AstNode): boolean {
  const container = valueContainer(node, ctx.astParent);

  if (container?.type === "return_statement") return true;

  const body =
    container?.type === "arrow_function"
      ? unwrap(container.childForFieldName("body"))
      : undefined;

  return body != null && sameSpan(body, node);
}

export function visitObject(ctx: WalkContext, node: AstNode) {
  let owner = ctx.objectDeclarations.get(node.startIndex);

  if (!owner && isReturnedObject(ctx, node)) {
    owner = emit(
      ctx,
      node,
      {
        role: "decl",
        name: "anonymous",
        declKind: "object",
      },
    );

    ctx.objectDeclarations.set(node.startIndex, owner);
  }

  visitChildren(ctx, node);
}

export function visitOwnedValue(
  ctx: WalkContext,
  value: AstNode,
  parent: AstNode,
  declaration?: Fact,
): void {
  const object = unwrap(value);

  if (declaration && object?.type === "object")
    ctx.objectDeclarations.set(object.startIndex, declaration);

  ctx.visit(value, parent);
}

export function visitPair(ctx: WalkContext, node: AstNode) {
  const value = node.childForFieldName("value");
  const key = node.childForFieldName("key");

  emitPropertyKey(ctx, key);

  if (key?.type === "computed_property_name") ctx.visit(key, node);

  const owner =
    node.type === "pair" && node.parent?.type === "object"
      ? ctx.objectDeclarations.get(node.parent.startIndex)
      : undefined;

  const name = memberName(key);

  const declaration =
    owner && key && name && !isFunctionOrClass(value)
      ? emitDecl(
          ctx,
          node,
          key,
          { name, declKind: "variable", declarationOwner: owner },
        )
      : undefined;

  if (value)
    visitOwnedValue(
      ctx,
      value,
      node,
      declaration,
    );
}

export function visitAssignment(ctx: WalkContext, node: AstNode) {
  const declaration = ctx.assignedDeclarations.get(node.startIndex);

  if (!declaration) {
    visitChildren(ctx, node);

    return;
  }

  const left = node.childForFieldName("left");
  const right = node.childForFieldName("right");

  if (left) ctx.visit(left, node);

  if (right)
    visitOwnedValue(
      ctx,
      right,
      node,
      declaration,
    );
}
