/** Диспетчер value-обхода, ссылки на значения и синтаксические границы. */
import {
  CLASS_NODES,
  FUNCTION_NODES,
  IDENT_NODES,
  SKIP_VALUE_NODES,
  TYPE_NODES,
  type AstNode,
} from "./ast.ts";
import { visitChildren, type WalkContext } from "./context.ts";
import {
  visitObject,
  visitPair,
  visitAssignment,
  visitShorthand,
  visitPatternShorthand,
} from "./value-members.ts";
import { takeIdent } from "./taken.ts";
import { visitTypeDecl, walkType } from "./type-position.ts";
import {
  visitDeclarator,
  visitEnum,
  visitFunction,
  visitLoop,
  visitCatch,
} from "./value-declarations.ts";
import { visitClass, visitField } from "./value-classes.ts";
import { visitCall } from "./value-calls.ts";
import { visitReference } from "./value-references.ts";
import { visitImport } from "./value-imports.ts";
import {
  visitJsxAttribute,
  visitJsxClosing,
  visitJsxTag,
} from "./value-jsx.ts";

/** `export { a } from` — имя на ребре reexport, не ref. `export { a }` без from не трогать. */
function visitExport(ctx: WalkContext, node: AstNode) {
  if (node.childForFieldName("source")) {
    for (const spec of node.descendantsOfType("export_specifier")) {
      takeIdent(ctx, spec.childForFieldName("name"));
      takeIdent(ctx, spec.childForFieldName("alias"));
    }
  }

  visitChildren(ctx, node);
}

function visitTemplateString(ctx: WalkContext, node: AstNode) {
  for (const child of node.namedChildren) {
    if (child.type === "template_substitution") ctx.visit(child, node);
  }
}

const BY_TYPE: Record<string, (ctx: WalkContext, node: AstNode) => void> = {
  ambient_declaration: visitChildren,
  interface_declaration: visitTypeDecl,
  type_alias_declaration: visitTypeDecl,
  enum_declaration: visitEnum,
  method_definition: (ctx, node) =>
    visitFunction(
      ctx,
      node,
      "method",
    ),
  call_expression: visitCall,
  new_expression: visitCall,
  jsx_opening_element: visitJsxTag,
  jsx_self_closing_element: visitJsxTag,
  jsx_closing_element: visitJsxClosing,
  variable_declarator: visitDeclarator,
  for_in_statement: visitLoop,
  catch_clause: visitCatch,
  import_statement: visitImport,
  export_statement: visitExport,
  field_definition: visitField,
  public_field_definition: visitField,
  jsx_attribute: visitJsxAttribute,
  pair: visitPair,
  pair_pattern: visitPair,
  shorthand_property_identifier: visitShorthand,
  shorthand_property_identifier_pattern: visitPatternShorthand,
  object: visitObject,
  assignment_expression: visitAssignment,
  template_string: visitTemplateString,
};

export function visitNode(ctx: WalkContext, node: AstNode) {
  const typed = BY_TYPE[node.type];

  if (typed) {
    typed(ctx, node);

    return;
  }

  if (TYPE_NODES.has(node.type)) {
    walkType(ctx, node);

    return;
  }

  if (SKIP_VALUE_NODES.has(node.type)) return;

  if (FUNCTION_NODES.has(node.type)) {
    visitFunction(
      ctx,
      node,
      "function",
    );

    return;
  }

  if (CLASS_NODES.has(node.type)) {
    visitClass(ctx, node);

    return;
  }

  if (IDENT_NODES.has(node.type)) {
    visitReference(ctx, node);

    return;
  }

  visitChildren(ctx, node);
}
