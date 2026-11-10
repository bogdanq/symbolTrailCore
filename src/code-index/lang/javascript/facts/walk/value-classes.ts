/** Объявления классов, их лексические области и значения полей. */
import type { Fact } from "../../../../fact-graph/model/types.ts";
import {
  assignedName,
  isFunctionOrClass,
  memberName,
  signatureOf,
  type AstNode,
} from "./ast.ts";
import {
  visitChildren,
  withClassScope,
  withExtends,
  withThis,
  type WalkContext,
} from "./context.ts";
import { emitDecl } from "./fact-emission.ts";
import { emitInstanceFields } from "./instance-fields.ts";
import {
  isStaticMember,
  memberOwner,
  valueContainer,
} from "./member-ownership.ts";
import { takeIdent } from "./taken.ts";
import { visitClassHeritage } from "./type-heritage.ts";
import { walkType } from "./type-position.ts";
import { visitOwnedValue } from "./value-members.ts";

export function visitClass(ctx: WalkContext, node: AstNode) {
  const nameNode = node.childForFieldName("name");
  const owner = memberOwner(ctx, node);
  const assigned = assignedName(node, ctx.astParent);

  const name =
    (owner ? assigned : undefined) ?? nameNode?.text ?? assigned ?? "anonymous";

  const container = valueContainer(node, ctx.astParent);

  const decl = emitDecl(
    ctx,
    node,
    nameNode,
    {
      name,
      declKind: "class",
      signature: signatureOf(node, ctx.source),
      declarationOwner: owner,
      object:
        owner?.declKind === "class" && !isStaticMember(container ?? node)
          ? "this"
          : undefined,
    },
  );

  withClassScope(
    ctx,
    decl,
    () => {
      withExtends(
        ctx,
        visitClassHeritage(ctx, node),
        () => {
          emitInstanceFields(ctx, node);
          visitChildren(ctx, node);
        },
      );
    },
  );
}

export function visitField(ctx: WalkContext, node: AstNode) {
  const nameNode =
    node.childForFieldName("property") ?? node.childForFieldName("name");

  const value = node.childForFieldName("value");
  const instance = !isStaticMember(node);
  let declaration: Fact | undefined;

  if (nameNode && memberName(nameNode)) {
    if (!isFunctionOrClass(value)) {
      declaration = emitDecl(
        ctx,
        node,
        nameNode,
        {
          name: nameNode.text,
          declKind: "variable",
          declarationOwner: ctx.classDeclaration,
          object: instance ? "this" : undefined,
          signature: signatureOf(node, ctx.source),
        },
      );
    }

    takeIdent(ctx, nameNode);
  }

  const type = node.childForFieldName("type");

  if (type) walkType(ctx, type);

  if (value)
    withThis(
      ctx,
      instance ? ctx.classDeclaration : undefined,
      () =>
        visitOwnedValue(
          ctx,
          value,
          node,
          declaration,
        ),
    );
}
