/** `require("x")` и деструктуризация specifiers; без паттерна → `["*"]`. */
import type Parser from "tree-sitter";
import { stripQuotes } from "./strip-quotes";

export function parseRequireModule(call: Parser.SyntaxNode): string[] {
  const pattern = call.parent?.childForFieldName("name");

  if (call.parent?.type !== "variable_declarator") return ["*"];

  if (call.parent.childForFieldName("value") !== call) return ["*"];

  if (!pattern || pattern.type !== "object_pattern") return ["*"];

  const names: string[] = [];

  for (const child of pattern.namedChildren) {
    if (
      child.type === "shorthand_property_identifier" ||
      child.type === "shorthand_property_identifier_pattern"
    ) {
      names.push(child.text);
    }

    else if (child.type === "pair" || child.type === "pair_pattern") {
      const key = child.childForFieldName("key") ?? child.namedChildren[0];
      names.push(key.text);
    }
  }

  return names.length > 0 ? names : ["*"];
}

export function requireSource(call: Parser.SyntaxNode): string | null {
  const fn = call.childForFieldName("function");

  if (fn?.type !== "identifier" || fn.text !== "require") return null;

  const args = call.childForFieldName("arguments");
  const arg = args?.namedChildren.find((child) => child.type !== "comment");

  return arg?.type === "string" ? stripQuotes(arg.text) : null;
}
