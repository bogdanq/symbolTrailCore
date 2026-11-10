/** Локальное имя import → source. Для `import { x } from "./a"; export { x }`. */
import type Parser from "tree-sitter";
import { walkImportClause, type ImportClauseCache } from "./import-clause";
import { stripQuotes } from "./strip-quotes";
import type { Binding } from "./types";

/**
 * Локальное имя import → `{ source, importedName }`.
 * `import { x } from "./a"; export { x as y }` — в AST у export нет from.
 * Clause — `walkImportClause` (local / importedName); source со statement.
 */
export function collectImportBindings(
  root: Parser.SyntaxNode,
  imports = root.descendantsOfType("import_statement"),
  cache?: ImportClauseCache,
) {
  const bindings = new Map<string, Binding>();

  for (const node of imports) {
    const sourceNode = node.childForFieldName("source");

    const clause = node.namedChildren.find((c) => c.type === "import_clause");

    if (!sourceNode || !clause) continue;

    const source = stripQuotes(sourceNode.text);

    for (const b of walkImportClause(clause, cache)) {
      bindings.set(b.local, { source, importedName: b.importedName });
    }
  }

  return bindings;
}
