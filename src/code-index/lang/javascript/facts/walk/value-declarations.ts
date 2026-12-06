/** Объявления функций, enum и переменных с их лексическими областями. */
import { emitBindings } from "./bindings.ts";
import type { Fact } from "../../../../fact-graph/model/types.ts";
import {
  assignedName,
  assignedThisMember,
  isFunctionOrClass,
  signatureOf,
  unwrap,
  type AstNode,
} from "./ast.ts";
import {
  visitChildren,
  withFunction,
  withParent,
  withThis,
  type WalkContext,
} from "./context.ts";
import { emitDecl } from "./fact-emission.ts";
import { takeIdent } from "./taken.ts";
import { walkType } from "./type-position.ts";
import {
  isStaticMember,
  memberOwner,
  valueContainer,
} from "./member-ownership.ts";
import { visitOwnedValue } from "./value-members.ts";
import { emitPropertyKey } from "./property-keys.ts";
import { isConstructorName, methodName } from "./ast/names.ts";

export { visitEnum } from "./value-enums.ts";

export function visitFunction(
  ctx: WalkContext,
  node: AstNode,
  declKind: "function" | "method",
) {
  const nameNode = node.childForFieldName("name");
  const owner = memberOwner(ctx, node);

  if (node.type === "method_definition" && node.parent?.type === "object")
    emitPropertyKey(ctx, nameNode);

  const assigned = assignedName(node, ctx.astParent);

  const declaredName =
    declKind === "method" ? methodName(nameNode) : nameNode?.text;

  const name =
    (owner ? assigned : undefined) ?? declaredName ?? assigned ?? "anonymous";

  const overrides =
    declKind === "method" &&
    owner?.declKind === "class" &&
    !isConstructorName(nameNode) &&
    (ctx.hasExtends ||
      node.namedChildren.some((c) => c.type === "override_modifier"))
      ? name
      : undefined;

  const container = valueContainer(node, ctx.astParent);

  const instance =
    owner?.declKind === "class" &&
    !isStaticMember(
      container?.type === "class_body" ? node : (container ?? node),
    );

  const decl = emitDecl(
    ctx,
    node,
    nameNode,
    {
      name,
      declKind,
      signature: signatureOf(node, ctx.source),
      overrides,
      object:
        instance || assignedThisMember(node, ctx.astParent)
          ? "this"
          : undefined,
      declarationOwner: owner,
    },
  );

  const thisOwner =
    declKind === "method" && instance
      ? owner
      : node.type === "arrow_function"
        ? ctx.thisDeclaration
        : undefined;

  visitFunctionBody(
    ctx,
    node,
    decl,
    thisOwner,
  );
}

function visitFunctionBody(
  ctx: WalkContext,
  node: AstNode,
  declaration: Fact,
  thisOwner: Fact | undefined,
): void {
  const params =
    node.childForFieldName("parameters") ??
    node.childForFieldName("parameter") ??
    null;

  withParent(
    ctx,
    declaration,
    () => {
      withFunction(
        ctx,
        declaration.name,
        () => {
          if (params)
            emitBindings(
              ctx,
              params,
              "parameter",
            );

          withThis(
            ctx,
            thisOwner,
            () => visitChildren(ctx, node),
          );
        },
      );
    },
  );
}

export function visitDeclarator(ctx: WalkContext, node: AstNode) {
  const name = node.childForFieldName("name");
  const value = node.childForFieldName("value");
  const type = node.childForFieldName("type");
  const skipVar = isFunctionOrClass(value) && name?.type === "identifier";
  let declaration: Fact | undefined;

  if (skipVar) takeIdent(ctx, name);

  else if (name?.type === "identifier") {
    declaration = emitDecl(
      ctx,
      node,
      name,
      { name: name.text, declKind: "variable" },
    );
  }

  else {
    emitBindings(
      ctx,
      name,
      "variable",
    );

    if (name) ctx.visit(name, node);
  }

  if (type) walkType(ctx, type);

  if (value)
    visitOwnedValue(
      ctx,
      value,
      node,
      unwrap(value)?.type === "object" ? declaration : undefined,
    );
}

export function visitLoop(ctx: WalkContext, node: AstNode) {
  if (node.childForFieldName("kind"))
    emitBindings(
      ctx,
      node.childForFieldName("left"),
      "variable",
    );

  visitChildren(ctx, node);
}

export function visitCatch(ctx: WalkContext, node: AstNode) {
  emitBindings(
    ctx,
    node.childForFieldName("parameter"),
    "variable",
  );

  visitChildren(ctx, node);
}
