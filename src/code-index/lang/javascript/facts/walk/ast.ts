/**
 * зона: классификация tree-sitter узлов и имена из AST
 * вход: type / unwrap / calleeOf
 * не сюда: emit фактов, origin
 * grep: TYPE_NODES, calleeOf, unwrap
 */
import type Parser from "tree-sitter";

export type AstNode = Parser.SyntaxNode;

export const TYPE_NODES = new Set([
  "type_annotation",
  "type_identifier",
  "predefined_type",
  "type_arguments",
  "type_parameters",
  "type_parameter",
  "generic_type",
  "union_type",
  "intersection_type",
  "object_type",
  "array_type",
  "tuple_type",
  "function_type",
  "index_type",
  "index_signature",
  "property_signature",
  "method_signature",
  "call_signature",
  "construct_signature",
  "interface_declaration",
  "type_alias_declaration",
  "ambient_declaration",
  "implements_clause",
  "constraint",
  "default_type",
  "lookup_type",
  "conditional_type",
  "infer_type",
  "readonly_type",
  "literal_type",
  "parenthesized_type",
  "nested_type_identifier",
  "template_literal_type",
  "this_type",
  "type_predicate",
  "asserts",
  "asserts_annotation",
  "mapped_type_clause",
  "flow_maybe_type",
  "existential_type",
  "import_type",
  "type_query",
]);

/** Комментарии и литералы: в value-walk не заходим. Type-узлы — отдельно (`TYPE_NODES`). */
export const SKIP_VALUE_NODES = new Set([
  "comment",
  "string",
  "string_fragment",
  "hash_bang_line",
  "regex",
  "number",
  "true",
  "false",
  "null",
  "undefined",
]);

export const FUNCTION_NODES = new Set([
  "function_declaration",
  "function_signature",
  "generator_function_declaration",
  "function_expression",
  "generator_function",
  "arrow_function",
]);

export const CLASS_NODES = new Set(["class_declaration", "class"]);

export const IDENT_NODES = new Set([
  "identifier",
  "jsx_identifier",
  "property_identifier",
  "private_property_identifier",
  "shorthand_property_identifier",
  "shorthand_property_identifier_pattern",
]);

export function sameSpan(a: AstNode, b: AstNode): boolean {
  return a.startIndex === b.startIndex && a.endIndex === b.endIndex;
}

export function childOfType(node: AstNode, type: string): AstNode | undefined {
  return node.namedChildren.find((c) => c.type === type);
}

export function unwrap(node: AstNode | null | undefined): AstNode | null {
  let cur = node ?? null;

  while (cur) {
    if (cur.type === "parenthesized_expression") {
      cur = cur.namedChildren[0] ?? null;
      continue;
    }

    if (
      cur.type === "as_expression" ||
      cur.type === "satisfies_expression" ||
      cur.type === "non_null_expression"
    ) {
      cur = cur.namedChildren[0] ?? null;
      continue;
    }

    if (cur.type === "type_assertion") {
      cur = cur.namedChildren.find((c) => c.type !== "type_arguments") ?? null;
      continue;
    }

    if (cur.type === "instantiation_expression") {
      cur = cur.childForFieldName("function") ?? cur.namedChildren[0] ?? null;
      continue;
    }

    break;
  }

  return cur;
}

export function isFunctionOrClass(node: AstNode | null): boolean {
  if (!node) return false;

  const cur = unwrap(node);

  return !!cur && (FUNCTION_NODES.has(cur.type) || CLASS_NODES.has(cur.type));
}

export function isIntrinsicJsx(name: string): boolean {
  return (
    name.length > 0 && name[0] === name[0].toLowerCase() && !name.includes(".")
  );
}

export function assignedThisMember(
  node: AstNode,
  parent = node.parent,
): AstNode | undefined {
  while (parent && parent.type !== "assignment_expression") {
    const value = unwrap(parent);

    if (!value || !sameSpan(value, node)) return undefined;

    parent = parent.parent;
  }

  if (parent?.type !== "assignment_expression") return undefined;

  const value = unwrap(parent.childForFieldName("right"));
  const left = parent.childForFieldName("left");

  if (
    !value ||
    !sameSpan(value, node) ||
    left?.type !== "member_expression" ||
    left.childForFieldName("object")?.type !== "this"
  )
    return undefined;

  const property = left.childForFieldName("property");

  return property && memberName(property) ? property : undefined;
}

export function assignedName(
  node: AstNode,
  parent = node.parent,
): string | undefined {
  while (parent) {
    const value = unwrap(parent);

    if (!value || !sameSpan(value, node)) break;

    parent = parent.parent;
  }

  if (!parent) return undefined;

  if (parent.type === "variable_declarator") {
    const value = unwrap(parent.childForFieldName("value"));

    if (value && sameSpan(value, node)) {
      const name = parent.childForFieldName("name");

      return name?.type === "identifier" ? name.text : undefined;
    }
  }

  if (parent.type === "pair") {
    const value = unwrap(parent.childForFieldName("value"));

    if (value && sameSpan(value, node))
      return parent.childForFieldName("key")?.text;
  }

  if (
    parent.type === "field_definition" ||
    parent.type === "public_field_definition"
  ) {
    const value = unwrap(parent.childForFieldName("value"));

    if (value && sameSpan(value, node)) {
      return (
        parent.childForFieldName("property")?.text ??
        parent.childForFieldName("name")?.text
      );
    }
  }

  return assignedThisMember(node, parent)?.text;
}

export function memberName(
  node: AstNode | null | undefined,
): string | undefined {
  if (!node) return undefined;

  if (
    node.type === "property_identifier" ||
    node.type === "private_property_identifier" ||
    node.type === "identifier" ||
    node.type === "jsx_identifier"
  ) {
    return node.text;
  }

  return undefined;
}

/** Прямой строковый ключ без вычисления выражений и декодирования escape. */
function subscriptName(node: AstNode): AstNode | undefined {
  const index = unwrap(node.childForFieldName("index"));

  if (
    !index ||
    (index.type !== "string" && index.type !== "template_string") ||
    index.namedChildren.length !== 1
  )
    return undefined;

  const name = index.namedChildren[0];

  return name?.type === "string_fragment" ? name : undefined;
}

export function calleeOf(fn: AstNode): {
  name: string;
  object?: string;
  node: AstNode;
  receiver?: AstNode | null;
} | null {
  const cur = unwrap(fn);

  if (!cur) return null;

  if (
    cur.type === "identifier" ||
    cur.type === "jsx_identifier" ||
    cur.type === "super"
  ) {
    return { name: cur.text, node: cur };
  }

  if (cur.type === "import") return { name: "import", node: cur };

  if (
    cur.type === "member_expression" ||
    cur.type === "jsx_member_expression" ||
    cur.type === "subscript_expression"
  ) {
    const subscript = cur.type === "subscript_expression";

    const prop = subscript
      ? subscriptName(cur)
      : cur.childForFieldName("property");

    const receiver = cur.childForFieldName("object");
    const obj = unwrap(receiver);
    const name = subscript ? prop?.text : memberName(prop);

    if (!name || !prop) return null;

    const object = objectPath(obj) ?? (subscript ? obj?.text : undefined);

    return object
      ? { name, object, node: prop, receiver }
      : { name, node: prop, receiver };
  }

  return null;
}

export function objectPath(
  node: AstNode | null | undefined,
): string | undefined {
  const cur = unwrap(node);

  if (!cur) return undefined;

  if (
    cur.type === "identifier" ||
    cur.type === "jsx_identifier" ||
    cur.type === "this" ||
    cur.type === "super"
  ) {
    return cur.text;
  }

  if (cur.type === "new_expression") {
    return objectPath(cur.childForFieldName("constructor"));
  }

  if (cur.type === "subscript_expression") return cur.text;

  if (cur.type === "call_expression") {
    const info = calleeOf(
      cur.childForFieldName("function") ?? cur.namedChildren[0],
    );

    if (!info) return undefined;

    return info.object ? `${info.object}.${info.name}` : info.name;
  }

  if (
    cur.type === "member_expression" ||
    cur.type === "jsx_member_expression"
  ) {
    const obj = objectPath(cur.childForFieldName("object"));
    const prop = memberName(cur.childForFieldName("property"));

    if (obj && prop) return `${obj}.${prop}`;

    return prop ?? obj;
  }

  return undefined;
}

/** Заголовок decl без тела — поле `signature`. */
export function signatureOf(node: AstNode, source?: string): string {
  const body =
    node.childForFieldName("body") ?? node.childForFieldName("value");

  if (!body) return source?.slice(node.startIndex, node.endIndex) ?? node.text;

  return source != null
    ? source.slice(node.startIndex, body.startIndex).trimEnd()
    : node.text.slice(0, body.startIndex - node.startIndex).trimEnd();
}

/** `span_start` decl: JSDoc `/**` перед узлом или `export_statement`; иначе `startIndex`. Не `/*` и не `//`. */
function jsdocStartBefore(node: AstNode): number | undefined {
  let start: number | undefined;
  let sib = node.previousSibling;

  while (sib && sib.type === "comment") {
    if (sib.text.startsWith("/**")) start = sib.startIndex;

    sib = sib.previousSibling;
  }

  return start;
}

export function declSpanStart(node: AstNode): number {
  let cur: AstNode | null = node;

  while (cur) {
    const start = jsdocStartBefore(cur);

    if (start != null) return start;

    const parent: AstNode | null = cur.parent;

    if (parent?.type !== "export_statement") break;

    cur = parent;
  }

  return node.startIndex;
}

export function refAccess(
  node: AstNode,
  parent = node.parent,
): "read" | "write" {
  if (!parent) return "read";

  const property =
    parent.type === "member_expression"
      ? parent.childForFieldName("property")
      : null;

  if (property && sameSpan(property, node)) {
    return refAccess(parent);
  }

  if (parent.type === "update_expression") return "write";

  if (
    parent.type === "assignment_expression" ||
    parent.type === "augmented_assignment_expression"
  ) {
    const left = parent.childForFieldName("left");

    if (left && sameSpan(left, node)) return "write";
  }

  return "read";
}

export function collectArgs(
  args: readonly AstNode[] | undefined,
): string[] | undefined {
  if (!args) return undefined;

  const names: string[] = [];

  for (const child of args) {
    if (child.type === "spread_element") continue;

    const cur = unwrap(child);

    if (cur?.type === "identifier") names.push(cur.text);
  }

  return names.length ? names : undefined;
}

/** Значения пропсов компонента: те же идентификаторы, что `collectArgs`. Spread — соседний `jsx_expression`, не атрибут. */
export function collectJsxArgs(node: AstNode): string[] | undefined {
  const names: string[] = [];

  for (const child of node.namedChildren) {
    if (child.type !== "jsx_attribute") continue;

    const ident = jsxAttrIdent(child);

    if (ident) names.push(ident);
  }

  return names.length ? names : undefined;
}

function jsxAttrIdent(attr: AstNode): string | undefined {
  for (const part of attr.namedChildren) {
    if (
      part.type === "property_identifier" ||
      part.type === "jsx_namespace_name"
    ) {
      continue;
    }

    const inner = part.type === "jsx_expression" ? part.namedChildren[0] : part;
    const cur = unwrap(inner);

    if (cur?.type === "identifier") return cur.text;
  }

  return undefined;
}
