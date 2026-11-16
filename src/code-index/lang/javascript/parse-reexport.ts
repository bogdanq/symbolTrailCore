/** `export { x } from` / `export * from` → RawImport kind reexport. */
import type Parser from "tree-sitter";
import { stripQuotes } from "./strip-quotes";
import type { RawImport } from "../../file-graph/types";
import { exportNamespace } from "./export-namespace.ts";

export function parseReexport(node: Parser.SyntaxNode): RawImport | null {
  const sourceNode = node.childForFieldName("source");

  if (!sourceNode) return null;

  const source = stripQuotes(sourceNode.text);

  const line = node.startPosition.row + 1;
  const namespace = exportNamespace(node);

  if (namespace) {
    return {
      source,
      specifiers: [namespace.name],
      kind: "reexport",
      line,
      ...(namespace.line !== line
        ? { nameLine: { [namespace.name]: namespace.line } }
        : {}),
    };
  }

  if (node.children.some((child) => child.type === "*")) {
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
