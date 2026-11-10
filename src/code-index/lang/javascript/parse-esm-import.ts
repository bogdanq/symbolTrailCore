/**
 * Clause → specifiers ребра файла: имена **во from**, не локальный alias.
 *   { a as b } → "a"; default → "default"; * as ns → star
 * Side-effect `import "./a"` сюда не попадает (нет clause).
 */
import type Parser from "tree-sitter";
import { walkImportClause, type ImportClauseCache } from "./import-clause";

export function parseESModule(
  clause: Parser.SyntaxNode,
  cache?: ImportClauseCache,
) {
  const names: string[] = [];
  const nameLine: Record<string, number> = {};
  let star = false;

  for (const b of walkImportClause(clause, cache)) {
    if (b.importedName === "*") {
      star = true;
      continue;
    }

    names.push(b.importedName);
    const prev = nameLine[b.importedName];

    nameLine[b.importedName] =
      prev == null ? b.importedLine : Math.min(prev, b.importedLine);
  }

  return { names, star, nameLine };
}
