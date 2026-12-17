/**
 * зона: destructuring / параметры → decl
 * вход: emitBindings(ctx, pattern, declKind)
 * не сюда: function/class decl, origin
 * grep: emitBindings
 */
import type { DeclKind } from "../../../../fact-graph/model/types.ts";
import { TYPE_NODES, unwrap, type AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { emit } from "./fact-emission.ts";
import { takeSpan } from "./taken.ts";
import { bindingScope } from "./binding-scope.ts";

const BINDING_NAMES = new Set([
  "identifier",
  "shorthand_property_identifier_pattern",
  "shorthand_property_identifier",
]);

function isBindingName(node: AstNode): boolean {
  return BINDING_NAMES.has(node.type);
}

function destructuredValue(node: AstNode): boolean {
  const parent = node.parent;
  const pattern = parent?.type === "pair_pattern" ? parent.parent : parent;
  const declaration = pattern?.parent;

  if (
    declaration?.type !== "variable_declarator" ||
    declaration.childForFieldName("type")
  )
    return false;

  const value = unwrap(declaration.childForFieldName("value"));

  return value?.type === "call_expression" || value?.type === "identifier";
}

function emitName(
  ctx: WalkContext,
  node: AstNode,
  declKind: DeclKind,
  span = node,
) {
  const start = node.startIndex;
  const end = node.endIndex;

  const fact = emit(
    ctx,
    node,
    {
      role: "decl",
      name: ctx.source?.slice(start, end) ?? node.text,
      declKind,
      span_start: span === node ? start : span.startIndex,
      span_end: span === node ? end : span.endIndex,
    },
    start,
  );

  const scope = bindingScope(node, declKind);

  if (scope) {
    const destructured = declKind === "variable" && destructuredValue(node);

    ctx.bindingScopes.set(fact, [
      { ...scope, space: "value", ...(destructured ? { destructured } : {}) },
    ]);
  }

  takeSpan(
    ctx,
    start,
    end,
  );
}

export function emitBindings(
  ctx: WalkContext,
  node: AstNode | null | undefined,
  declKind: DeclKind,
) {
  if (!node) return;

  if (TYPE_NODES.has(node.type)) return;

  if (isBindingName(node)) {
    emitName(
      ctx,
      node,
      declKind,
    );

    return;
  }

  if (node.type === "pair_pattern") {
    emitBindings(
      ctx,
      node.childForFieldName("value"),
      declKind,
    );

    return;
  }

  if (node.type === "object_assignment_pattern") {
    emitBindings(
      ctx,
      node.childForFieldName("left"),
      declKind,
    );

    return;
  }

  if (node.type === "assignment_pattern") {
    const left = node.childForFieldName("left");

    if (left && isBindingName(left)) {
      emitName(
        ctx,
        left,
        declKind,
        node,
      );

      return;
    }

    emitBindings(
      ctx,
      left,
      declKind,
    );

    return;
  }

  if (
    node.type === "required_parameter" ||
    node.type === "optional_parameter" ||
    node.type === "rest_parameter"
  ) {
    emitBindings(
      ctx,
      node.childForFieldName("pattern") ??
        node.childForFieldName("name") ??
        node.namedChildren[0],
      declKind,
    );

    return;
  }

  if (node.type === "rest_pattern") {
    emitBindings(
      ctx,
      node.namedChildren[0],
      declKind,
    );

    return;
  }

  for (const child of node.namedChildren)
    emitBindings(
      ctx,
      child,
      declKind,
    );
}
