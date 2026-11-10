/** Парсер файлового графа: язык по расширению. Кэш Parser. */
import * as path from "path";
import Parser from "tree-sitter";
import JavaScript from "tree-sitter-javascript";
import TypeScript from "tree-sitter-typescript";
import ts from "typescript";

const LANGUAGE_BY_EXT: Record<string, unknown> = {
  ".js": JavaScript,
  ".jsx": JavaScript,
  ".mjs": JavaScript,
  ".cjs": JavaScript,
  ".ts": TypeScript.typescript,
  ".mts": TypeScript.typescript,
  ".cts": TypeScript.typescript,
  ".tsx": TypeScript.tsx,
};

const parsers = new Map<unknown, Parser>();
const moduleQueries = new Map<unknown, Map<boolean, Parser.Query>>();

/** Только узлы модуля: обычные member-вызовы не нужны разбору импортов. */
export function moduleCaptures(
  filePath: string,
  root: Parser.SyntaxNode,
  code: string,
) {
  const language =
    "language" in root.tree
      ? root.tree.language
      : LANGUAGE_BY_EXT[path.extname(filePath).toLowerCase()];

  const withRequire = code.includes("require");
  let queries = moduleQueries.get(language);

  if (!queries) {
    queries = new Map();
    moduleQueries.set(language, queries);
  }

  let query = queries.get(withRequire);

  if (!query) {
    query = new Parser.Query(
      language as Parser.Language,
      `
      (import_statement) @import
      (export_statement) @export
      (export_specifier) @specifier
      (call_expression function: (import)) @call
      ${withRequire ? "(call_expression function: (identifier)) @call" : ""}
      ${language === JavaScript ? "" : "(ambient_declaration) @ambient"}
    `,
    );

    queries.set(withRequire, query);
  }

  return query.captures(root);
}

function getParser(language: unknown): Parser {
  let parser = parsers.get(language);

  if (!parser) {
    parser = new Parser();
    parser.setLanguage(language as Parser.Language);
    parsers.set(language, parser);
  }

  return parser;
}

export function parseFile(filePath: string, code: string) {
  const language = LANGUAGE_BY_EXT[path.extname(filePath).toLowerCase()];

  if (!language) return null;

  const root = getParser(language).parse(code).rootNode;

  if (language === JavaScript && root.hasError) {
    const recovered = getParser(TypeScript.tsx).parse(code).rootNode;

    if (!recovered.hasError && validJavascript(filePath, code))
      return recovered;
  }

  return root;
}

/** Грамматика TSX восстанавливает JSX только после проверки синтаксиса JavaScript. */
function validJavascript(filePath: string, code: string): boolean {
  const result = ts.transpileModule(code, {
    fileName: filePath,
    reportDiagnostics: true,
    compilerOptions: {
      allowJs: true,
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
    },
  });

  return !result.diagnostics?.some(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
}
