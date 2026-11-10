/** Объявления типов и рекурсивный обход type-позиций. */
import { childOfType, sameSpan, signatureOf, type AstNode } from "./ast.ts";
import {
  withClass,
  withParent,
  type VisitFn,
  type WalkContext,
} from "./context.ts";
import { emitDecl } from "./fact-emission.ts";
import { takeIdent } from "./taken.ts";
import { emitType } from "./type-emission.ts";
import {
  visitMethodSignature,
  visitObjectType,
  visitTypeProperty,
} from "./type-members.ts";

export { emitType } from "./type-emission.ts";
export { walkHeritage, visitClassHeritage } from "./type-heritage.ts";

export function visitPropertySignature(ctx: WalkContext, node: AstNode) {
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

function walkTypeParameter(ctx: WalkContext, node: AstNode) {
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

  for (const child of node.namedChildren) {
    if (name && sameSpan(child, name)) continue;

    walkType(ctx, child);
  }
}

function walkMappedType(ctx: WalkContext, node: AstNode) {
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

  for (const child of node.namedChildren) {
    if (name && sameSpan(child, name)) continue;

    walkType(ctx, child);
  }
}

function walkInferType(ctx: WalkContext, node: AstNode) {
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

  for (const child of node.namedChildren) {
    if (name && sameSpan(child, name)) continue;

    walkType(ctx, child);
  }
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

function walkTypeQuery(ctx: WalkContext, node: AstNode) {
  for (const child of node.namedChildren) {
    if (
      child.type === "identifier" ||
      child.type === "type_identifier" ||
      child.type === "property_identifier"
    ) {
      emitType(ctx, child);
      continue;
    }

    walkType(ctx, child);
  }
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
  type_parameter: walkTypeParameter,
  mapped_type_clause: walkMappedType,
  infer_type: walkInferType,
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
