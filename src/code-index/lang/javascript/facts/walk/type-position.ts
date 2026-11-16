/** Объявления типов и рекурсивный обход type-позиций. */
import { childOfType, sameSpan, signatureOf, type AstNode } from "./ast.ts";
import {
  withClass,
  withParent,
  type VisitFn,
  type WalkContext,
} from "./context.ts";
import { emitDecl } from "./fact-emission.ts";
import {
  walkTypeParameter,
  walkMappedType,
  walkInferType,
} from "./type-bindings.ts";
import { emitType } from "./type-emission.ts";
import {
  visitMethodSignature,
  visitObjectType,
  visitTypeProperty,
} from "./type-members.ts";

export { emitType } from "./type-emission.ts";
export { visitClassHeritage } from "./type-heritage.ts";

function visitPropertySignature(ctx: WalkContext, node: AstNode) {
  visitTypeProperty(
    ctx,
    node,
    walkType,
  );
}

export function visitTypeDecl(ctx: WalkContext, node: AstNode) {
  const nameNode = node.childForFieldName("name");
  const name = nameNode?.text ?? "anonymous";

  const decl = emitDecl(
    ctx,
    node,
    nameNode,
    {
      name,
      declKind: "type",
      signature: signatureOf(node, ctx.source),
    },
  );

  withClass(
    ctx,
    name,
    () => {
      withParent(
        ctx,
        decl,
        () => {
          for (const child of node.namedChildren) {
            if (nameNode && sameSpan(child, nameNode)) continue;

            walkType(ctx, child);
          }
        },
      );
    },
  );
}

function walkGenericType(ctx: WalkContext, node: AstNode) {
  const name = node.childForFieldName("name") ?? node.namedChildren[0];

  if (name) walkType(ctx, name);

  const args =
    node.childForFieldName("type_arguments") ??
    childOfType(node, "type_arguments");

  if (args) walkType(ctx, args);
}

function walkNestedType(ctx: WalkContext, node: AstNode) {
  const parts = node.namedChildren;
  const last = parts[parts.length - 1];

  const head =
    parts.length > 1
      ? parts
          .slice(0, -1)
          .map((p) => p.text)
          .join(".")
      : undefined;

  if (
    last &&
    (last.type === "type_identifier" ||
      last.type === "identifier" ||
      last.type === "property_identifier")
  ) {
    emitType(
      ctx,
      last,
      head,
    );
  }

  for (const part of parts) {
    if (last && sameSpan(part, last)) continue;

    walkType(ctx, part);
  }
}

/** Квалификатор собирается из выражения, типовые аргументы обходятся отдельно. */
function walkTypeQuery(ctx: WalkContext, node: AstNode): string | undefined {
  let qualifier: string | undefined;

  for (const child of node.namedChildren) {
    if (
      child.type === "instantiation_expression" ||
      child.type === "member_expression"
    ) {
      qualifier = walkTypeQuery(ctx, child);

      continue;
    }

    if (
      child.type === "identifier" ||
      child.type === "type_identifier" ||
      child.type === "property_identifier"
    ) {
      const object = node.type === "member_expression" ? qualifier : undefined;

      emitType(
        ctx,
        child,
        object,
      );

      qualifier = object ? `${object}.${child.text}` : child.text;

      continue;
    }

    walkType(ctx, child);
  }

  return qualifier;
}

function walkTypeIdentifier(ctx: WalkContext, node: AstNode): void {
  const parent = node.parent?.type;

  if (parent === "type_query" || parent === "nested_type_identifier") {
    emitType(ctx, node);
  }
}

const TYPE_VISITORS: Partial<Record<string, VisitFn>> = {
  interface_declaration: visitTypeDecl,
  type_alias_declaration: visitTypeDecl,
  enum_declaration: (ctx, node) => ctx.visit(node),
  predefined_type: () => {},
  this_type: () => {},
  literal_type: () => {},
  type_parameter: (ctx, node) =>
    walkTypeParameter(
      ctx,
      node,
      walkType,
    ),
  mapped_type_clause: (ctx, node) =>
    walkMappedType(
      ctx,
      node,
      walkType,
    ),
  infer_type: (ctx, node) =>
    walkInferType(
      ctx,
      node,
      walkType,
    ),
  generic_type: walkGenericType,
  nested_type_identifier: walkNestedType,
  type_query: walkTypeQuery,
  type_identifier: emitType,
  identifier: walkTypeIdentifier,
  property_identifier(ctx, node) {
    if (node.parent?.type === "member_expression") emitType(ctx, node);
  },
  property_signature: visitPropertySignature,
  object_type: (ctx, node) =>
    visitObjectType(
      ctx,
      node,
      walkType,
    ),
  method_signature: (ctx, node) =>
    visitMethodSignature(
      ctx,
      node,
      walkType,
    ),
};

export function walkType(ctx: WalkContext, node: AstNode): void {
  const visit = TYPE_VISITORS[node.type];

  if (visit) {
    visit(ctx, node);

    return;
  }

  for (const child of node.namedChildren) walkType(ctx, child);
}
