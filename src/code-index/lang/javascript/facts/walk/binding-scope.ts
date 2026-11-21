/** Синтаксическая область binding отдельно от владельца объявления и его значения. */
import type { DeclKind } from "../../../../fact-graph/model/types.ts";
import type { BindingRange, BindingSpace } from "../../binding-scopes.ts";
import {
  CLASS_NODES,
  FUNCTION_NODES,
  assignedName,
  type AstNode,
} from "./ast.ts";
import { valueContainer } from "./member-ownership.ts";

const BLOCK_SCOPES = new Set([
  "program",
  "statement_block",
  "switch_body",
  "for_statement",
  "for_in_statement",
  "catch_clause",
  "class_static_block",
]);

function isFunction(node: AstNode): boolean {
  return FUNCTION_NODES.has(node.type) || node.type === "method_definition";
}

function range(node: AstNode): BindingRange {
  return { start: node.startIndex, end: node.endIndex };
}

export function bindingSpace(node: AstNode, declKind?: DeclKind): BindingSpace {
  if (node.type === "enum_declaration" || node.type === "class_declaration")
    return "both";

  return declKind === "type" || declKind === "type-parameter"
    ? "type"
    : "value";
}

export function bindingScope(
  node: AstNode,
  declKind: DeclKind | undefined,
): BindingRange | undefined {
  if (node.type === "type_parameter") {
    const owner = node.parent?.parent;

    return owner ? range(owner) : undefined;
  }

  if (declKind === "parameter") {
    let owner = node.parent;

    while (owner) {
      if (isFunction(owner)) return range(owner);

      owner = owner.parent;
    }

    return undefined;
  }

  let declaration = node;

  if (FUNCTION_NODES.has(node.type) || CLASS_NODES.has(node.type)) {
    const container = valueContainer(node);
    const name = node.childForFieldName("name")?.text;
    const assigned = assignedName(node);

    if (
      container?.type === "variable_declarator" &&
      (!name || name === assigned)
    )
      declaration = container;

    else if (
      !node.type.endsWith("_declaration") &&
      node.type !== "method_definition"
    )
      return range(node);
  }

  let hoisted = false;
  let owner = declaration.parent;

  while (owner) {
    if (
      owner.type === "variable_declaration" ||
      (owner.type === "for_in_statement" &&
        owner.childForFieldName("kind")?.text === "var")
    )
      hoisted = true;

    if (isFunction(owner)) {
      return range(owner.childForFieldName("body") ?? owner);
    }

    if (BLOCK_SCOPES.has(owner.type)) {
      if (
        !hoisted ||
        owner.type === "program" ||
        owner.type === "class_static_block"
      )
        return range(owner);
    }

    owner = owner.parent;
  }

  return undefined;
}
