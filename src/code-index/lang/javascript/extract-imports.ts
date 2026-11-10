/** Импорты и реэкспорты одного файла → RawImport[] (source, specifiers, kind, line). */
import * as fs from "fs";
import type Parser from "tree-sitter";
import { parseFile } from "./parser";
import { stripQuotes } from "./strip-quotes";
import { parseESModule } from "./parse-esm-import";
import {
  dynamicImportSource,
  dynamicImportResult,
} from "./parse-dynamic-import";
import { parseRequireModule, requireSource } from "./parse-require";
import { parseReexport } from "./parse-reexport";
import type { RawImport } from "../../file-graph/types";
import type { ImportClauseCache } from "./import-clause.ts";

function importLine(node: Parser.SyntaxNode): number {
  return node.startPosition.row + 1;
}

/** Строки имён, которые не совпадают со строкой statement. `*` и side-effect — нет. */
function nameLinesOffStatement(
  specifiers: string[],
  statementLine: number,
  nameLine: Record<string, number>,
): Record<string, number> | undefined {
  if (specifiers[0] === "*") return undefined;

  const kept: Record<string, number> = {};

  for (const name of specifiers) {
    const at = nameLine[name];

    if (at != null && at !== statementLine) kept[name] = at;
  }

  return Object.keys(kept).length > 0 ? kept : undefined;
}

/** Импорты уже разобранного дерева. Файл не читает. */
export function importsFromRoot(
  root: Parser.SyntaxNode,
  nodes?: {
    imports: Parser.SyntaxNode[];
    calls: Parser.SyntaxNode[];
    exports: Parser.SyntaxNode[];
    importClauses?: ImportClauseCache;
  },
): RawImport[] {
  const result: RawImport[] = [];

  for (const node of nodes?.imports ??
    root.descendantsOfType("import_statement")) {
    const sourceNode = node.childForFieldName("source");

    if (!sourceNode) continue;

    const source = stripQuotes(sourceNode.text);

    const clause = node.namedChildren.find((c) => c.type === "import_clause");

    const line = importLine(node);

    if (!clause) {
      result.push({
        source,
        specifiers: ["*"],
        kind: "import",
        line,
        sideEffect: true,
        importRange: {
          line,
          column: node.startPosition.column + 1,
          endLine: node.endPosition.row + 1,
          endColumn: node.endPosition.column + 1,
        },
      });

      continue;
    }

    const { names, star, nameLine } = parseESModule(
      clause,
      nodes?.importClauses,
    );

    const specifiers = star || names.length === 0 ? ["*"] : names;

    const kept = nameLinesOffStatement(
      specifiers,
      line,
      nameLine,
    );

    result.push({
      source,
      specifiers,
      kind: "import",
      line,
      ...(kept ? { nameLine: kept } : {}),
    });
  }

  for (const node of nodes?.calls ??
    root.descendantsOfType("call_expression")) {
    const required = requireSource(node);

    if (required) {
      result.push({
        source: required,
        specifiers: parseRequireModule(node),
        kind: "import",
        line: importLine(node),
      });

      continue;
    }

    const dyn = dynamicImportSource(node);

    if (!dyn) continue;

    const loaderResult = dynamicImportResult(node);

    result.push({
      source: dyn,
      specifiers: ["*"],
      kind: "import",
      line: importLine(node),
      ...(loaderResult ? { loaderResult } : {}),
    });
  }

  for (const node of nodes?.exports ??
    root.descendantsOfType("export_statement")) {
    const reexport = parseReexport(node);

    if (reexport) result.push(reexport);
  }

  return result;
}

export function extractImports(filePath: string): RawImport[] {
  try {
    const code = fs.readFileSync(filePath, "utf-8");
    const root = parseFile(filePath, code);

    if (!root) return [];

    return importsFromRoot(root);
  }

  catch {
    return [];
  }
}
