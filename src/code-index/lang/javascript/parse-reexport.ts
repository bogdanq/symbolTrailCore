/** `export { x } from` / `export * from` → RawImport kind reexport. */
import type Parser from "tree-sitter";
import { stripQuotes } from "./strip-quotes";
import type { RawImport } from "../../file-graph/types";

export function parseReexport(node: Parser.SyntaxNode): RawImport | null {
  const sourceNode = node.childForFieldName("source");

  if (!sourceNode) return null;

  const source = stripQuotes(sourceNode.text);

  const hasStar =
    node.children.some((c) => c.type === "*") ||
    node.namedChildren.some((c) => c.type === "namespace_export");

  const line = node.startPosition.row + 1;

  if (hasStar) {
    return { source, specifiers: ["*"], kind: "reexport", line };
  }

  const names: string[] = [];
  const nameLine: Record<string, number> = {};

  for (const spec of node.descendantsOfType("export_specifier")) {
    const alias = spec.childForFieldName("alias");
    const name = spec.childForFieldName("name");

    if (!name) continue;

    const exported = alias?.text ?? name.text;
    names.push(exported);

    if (name.startPosition.row + 1 !== line)
      nameLine[exported] = name.startPosition.row + 1;
  }

  return {
    source,
    specifiers: names.length > 0 ? names : ["*"],
    kind: "reexport",
    line,
    ...(Object.keys(nameLine).length ? { nameLine } : {}),
  };
}
