/** Члены именованных и анонимных объектных типов: объявления и аннотации. */
import type { Fact } from "../../../../fact-graph/model/types.ts";
import { memberName, sameSpan, signatureOf, type AstNode } from "./ast.ts";
import {
  withClass,
  withParent,
  type VisitFn,
  type WalkContext,
} from "./context.ts";
import { emit, emitDecl } from "./fact-emission.ts";
import { takeIdent } from "./taken.ts";

/** Тело уже адресуется именованным типом или текущим контрактным объявлением. */
function namedTypeField(ctx: WalkContext, node: AstNode): boolean {
  const body = node.parent;
  const owner = body?.parent?.type;

  return (
    (body?.type === "object_type" &&
      (owner === "type_alias_declaration" ||
        (ctx.typeMemberBody != null && sameSpan(body, ctx.typeMemberBody)))) ||
    (body?.type === "interface_body" && owner === "interface_declaration")
  );
}

function visitNestedPropertyType(
  ctx: WalkContext,
  body: AstNode,
  declaration: Fact,
  visitType: VisitFn,
) {
  const previous = ctx.typeMemberBody;
  ctx.typeMemberBody = body;

  try {
    withClass(
      ctx,
      ctx.inClass ? `${ctx.inClass}.${declaration.name}` : declaration.name,
      () => {
        withParent(
          ctx,
          declaration,
          () => visitType(ctx, body),
        );
      },
    );
  }

  finally {
    ctx.typeMemberBody = previous;
  }
}

export function visitObjectType(
  ctx: WalkContext,
  node: AstNode,
  visitType: VisitFn,
) {
  if (
    node.parent?.type === "type_alias_declaration" ||
    (ctx.typeMemberBody != null && sameSpan(node, ctx.typeMemberBody))
  ) {
    for (const child of node.namedChildren) visitType(ctx, child);

    return;
  }

  const declaration = emit(
    ctx,
    node,
    {
      role: "decl",
      name: `anonymous@${node.startIndex}`,
      declKind: "type",
      span_start: node.startIndex,
      span_end: node.endIndex,
      signature: signatureOf(node, ctx.source),
    },
  );

  visitNestedPropertyType(
    ctx,
    node,
    declaration,
    visitType,
  );
}

export function visitTypeProperty(
  ctx: WalkContext,
  node: AstNode,
  visitType: VisitFn,
) {
  const nameNode = node.childForFieldName("name");
  const name = nameNode ? (memberName(nameNode) ?? nameNode.text) : undefined;
  const type = node.childForFieldName("type");

  if (name && nameNode && namedTypeField(ctx, node)) {
    const declaration = emit(
      ctx,
      nameNode,
      {
        role: "decl",
        name,
        declKind: "variable",
        span_start: node.startIndex,
        span_end: node.endIndex,
      },
    );

    takeIdent(ctx, nameNode);

    const body = type?.namedChildren.find(
      (child) => child.type === "object_type",
    );

    if (body) {
      visitNestedPropertyType(
        ctx,
        body,
        declaration,
        visitType,
      );

      return;
    }
  }

  if (type) visitType(ctx, type);
}

export function visitMethodSignature(
  ctx: WalkContext,
  node: AstNode,
  visitType: VisitFn,
) {
  const nameNode = node.childForFieldName("name");
  const name = nameNode ? (memberName(nameNode) ?? nameNode.text) : undefined;

  if (!name || !namedTypeField(ctx, node)) {
    for (const child of node.namedChildren) visitType(ctx, child);

    return;
  }

  const declaration = emitDecl(
    ctx,
    node,
    nameNode,
    {
      name,
      declKind: "method",
      signature: signatureOf(node, ctx.source),
    },
  );

  withParent(
    ctx,
    declaration,
    () => {
      for (const child of node.namedChildren) visitType(ctx, child);
    },
  );
}
