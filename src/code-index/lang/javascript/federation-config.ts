/** Статические name/exposes из конфигурации сборщика; JavaScript не исполняется. */
import type Parser from "tree-sitter";
import { parseFile } from "./parser.ts";

type StaticObject = { [key: string]: StaticValue };
type StaticValue = string | StaticObject;

export type FederationConfig = {
  name: string;
  exposes: Record<string, string>;
};

/** Читает строковый литерал без escape-последовательностей. */
function stringOf(node: Parser.SyntaxNode): string | undefined {
  if (node.type !== "string") return undefined;

  const fragments = node.namedChildren;

  if (fragments.some((child) => child.type !== "string_fragment"))
    return undefined;

  return fragments.map((child) => child.text).join("");
}

/** Разрешает строки и объекты через локальные переменные и spread. */
function staticValue(
  node: Parser.SyntaxNode,
  bindings: Map<string, Parser.SyntaxNode>,
  seen = new Set<string>(),
): StaticValue | undefined {
  if (node.type === "string") return stringOf(node);

  if (node.type === "identifier") {
    if (seen.has(node.text)) return undefined;

    const value = bindings.get(node.text);

    if (!value) return undefined;

    return staticValue(
      value,
      bindings,
      new Set([...seen, node.text]),
    );
  }

  if (
    node.type === "parenthesized_expression" ||
    node.type === "as_expression" ||
    node.type === "satisfies_expression"
  ) {
    const value = node.namedChildren[0];

    return value
      ? staticValue(
          value,
          bindings,
          seen,
        )
      : undefined;
  }

  if (node.type !== "object") return undefined;

  const object: StaticObject = Object.create(null);

  for (const member of node.namedChildren) {
    if (member.type === "spread_element") {
      const value = member.namedChildren[0];

      const spread = value
        ? staticValue(
            value,
            bindings,
            seen,
          )
        : undefined;

      if (!spread || typeof spread === "string") return undefined;

      Object.assign(object, spread);

      continue;
    }

    const key = member.childForFieldName("key");

    const value =
      member.type === "shorthand_property_identifier"
        ? bindings.get(member.text)
        : member.childForFieldName("value");

    const name = key
      ? (stringOf(key) ??
        (key.type === "property_identifier" ? key.text : undefined))
      : member.text;

    if (!name || !value) continue;

    const resolved = staticValue(
      value,
      bindings,
      seen,
    );

    if (resolved !== undefined) object[name] = resolved;

    else delete object[name];
  }

  return object;
}

/** Извлекает name и карту exposes без исполнения кода. */
export function parseFederationConfig(
  file: string,
  code: string,
): FederationConfig | undefined {
  const root = parseFile(file, code);

  if (!root) return undefined;

  const bindings = new Map<string, Parser.SyntaxNode>();

  for (const statement of root.namedChildren) {
    const declaration =
      statement.type === "export_statement"
        ? statement.childForFieldName("declaration")
        : statement;

    if (
      !declaration ||
      (declaration.type !== "lexical_declaration" &&
        declaration.type !== "variable_declaration")
    )
      continue;

    for (const binding of declaration.namedChildren) {
      const name = binding.childForFieldName("name");
      const value = binding.childForFieldName("value");

      if (name?.type === "identifier" && value) bindings.set(name.text, value);
    }
  }

  for (const node of root.descendantsOfType("object")) {
    const candidate = node.namedChildren.some((member) => {
      if (member.type === "spread_element") return true;

      const key = member.childForFieldName("key");
      const name = key ? (stringOf(key) ?? key.text) : member.text;

      return name === "exposes";
    });

    if (!candidate) continue;

    const value = staticValue(node, bindings);

    if (
      !value ||
      typeof value === "string" ||
      typeof value.name !== "string" ||
      !value.exposes ||
      typeof value.exposes === "string"
    )
      continue;

    const exposes: Record<string, string> = Object.create(null);

    for (const [key, target] of Object.entries(value.exposes)) {
      if (typeof target === "string" && target.startsWith("./"))
        exposes[key === "." ? "." : `./${key.replace(/^\.\//, "")}`] = target;
    }

    return { name: value.name, exposes };
  }

  return undefined;
}
