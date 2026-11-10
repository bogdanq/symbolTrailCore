import type Parser from "tree-sitter";

const DECL_TYPES = new Set([
  "function_declaration",
  "class_declaration",
  "variable_declaration",
  "lexical_declaration",
  "generator_function_declaration",
  "enum_declaration",
  "type_alias_declaration",
  "interface_declaration",
]);

export function exportDeclarationSyntax(node: Parser.SyntaxNode) {
  return (
    node.childForFieldName("declaration") ??
    node.children.find((child) => DECL_TYPES.has(child.type))
  );
}

/** Имена в binding-шаблоне: `{ x }`, `{ x: y }` → `y`, `[x]`; как facts emitBindings. */
function collectBindingNames(
  node: Parser.SyntaxNode | null | undefined,
  sites: Map<string, Parser.SyntaxNode>,
) {
  if (!node) return;

  if (
    node.type === "identifier" ||
    node.type === "shorthand_property_identifier_pattern" ||
    node.type === "shorthand_property_identifier"
  ) {
    sites.set(node.text, node);

    return;
  }

  if (node.type === "pair_pattern") {
    collectBindingNames(node.childForFieldName("value"), sites);

    return;
  }

  if (
    node.type === "assignment_pattern" ||
    node.type === "object_assignment_pattern"
  ) {
    collectBindingNames(node.childForFieldName("left"), sites);

    return;
  }

  if (node.type === "rest_pattern") {
    collectBindingNames(node.namedChildren[0], sites);

    return;
  }

  for (const child of node.namedChildren) collectBindingNames(child, sites);
}

export function addDeclaratorBindings(
  declaration: Parser.SyntaxNode,
  sites: Map<string, Parser.SyntaxNode>,
) {
  for (const child of declaration.children) {
    if (child.type !== "variable_declarator") continue;

    collectBindingNames(child.childForFieldName("name"), sites);
  }
}

/** Top-level binding → identifier / pattern. Для `export { foo }` line — декларация, не specifier. */
export function localNameSites(root: Parser.SyntaxNode) {
  const sites = new Map<string, Parser.SyntaxNode>();

  for (const stmt of root.namedChildren) {
    collectLocalNames(stmt, sites);
  }

  return sites;
}

function collectLocalNames(
  stmt: Parser.SyntaxNode,
  sites: Map<string, Parser.SyntaxNode>,
) {
  if (stmt.type === "export_statement") {
    if (stmt.childForFieldName("source")) return;

    const declaration = exportDeclarationSyntax(stmt);

    if (declaration) collectLocalNames(declaration, sites);

    return;
  }

  if (
    stmt.type === "function_declaration" ||
    stmt.type === "class_declaration" ||
    stmt.type === "generator_function_declaration" ||
    stmt.type === "enum_declaration" ||
    stmt.type === "type_alias_declaration" ||
    stmt.type === "interface_declaration"
  ) {
    const name = stmt.childForFieldName("name");

    if (name) sites.set(name.text, name);

    return;
  }

  if (
    stmt.type === "variable_declaration" ||
    stmt.type === "lexical_declaration"
  ) {
    addDeclaratorBindings(stmt, sites);
  }
}
