/** Обход import_clause: локальное имя и имя во from. Без source и без графа. */
import type Parser from "tree-sitter";

export type ImportLocal = {
  /** `b` в `{ a as b }` / default identifier / `ns` в `* as ns` */
  local: string;
  /** `a` во from; default → `"default"`; `* as ns` → `"*"` */
  importedName: string;
  /** 1-based строка имени во from (`a` в `{ a as b }`, не алиас) */
  importedLine: number;
  /** Узел локального имени и диапазон TS import-binding, включая alias. */
  localNode: Parser.SyntaxNode;
  bindingNode: Parser.SyntaxNode;
  typeOnly?: true;
};

/** Живёт один parseModule: повторный разбор clause для рёбер и витрины не нужен. */
export type ImportClauseCache = Map<Parser.SyntaxNode, ImportLocal[]>;

function createImportLocal(
  localNode: Parser.SyntaxNode,
  bindingNode: Parser.SyntaxNode,
  importedName: string,
  importedLine: number,
  typeOnly: boolean | undefined,
): ImportLocal {
  return {
    local: localNode.text,
    importedName,
    importedLine,
    localNode,
    bindingNode,
    ...(typeOnly ? { typeOnly: true } : {}),
  };
}

/**
 * Один import_clause → список локалов. Не ходит в source / file-map.
 *
 *   import foo from "./a"     foo, importedName default
 *   import * as ns from "./a" ns, importedName *
 *   import { a as b }         b, importedName a
 *   import { type Foo }       Foo
 *
 * parseESModule — importedName (specifiers ребра).
 * collectImportBindings — local + importedName + source.
 */
export function walkImportClause(
  clause: Parser.SyntaxNode,
  cache?: ImportClauseCache,
): ImportLocal[] {
  const cached = cache?.get(clause);

  if (cached) return cached;

  const out: ImportLocal[] = [];
  const typeOnly = clause.parent?.children.some((node) => node.type === "type");

  for (const child of clause.namedChildren) {
    if (child.type === "identifier") {
      out.push(
        createImportLocal(
          child,
          child,
          "default",
          child.startPosition.row + 1,
          typeOnly,
        ),
      );
    }

    else if (child.type === "namespace_import") {
      const id =
        child.childForFieldName("name") ??
        child.namedChildren.find((c) => c.type === "identifier");

      if (id) {
        out.push(
          createImportLocal(
            id,
            child,
            "*",
            id.startPosition.row + 1,
            typeOnly,
          ),
        );
      }
    }

    else if (child.type === "named_imports") {
      for (const spec of child.descendantsOfType("import_specifier")) {
        const name = spec.childForFieldName("name");
        const alias = spec.childForFieldName("alias");
        const localNode = alias ?? name;

        if (!name || !localNode) continue;

        const specifierTypeOnly =
          typeOnly || spec.children.some((node) => node.type === "type");

        out.push(
          createImportLocal(
            localNode,
            spec,
            name.text,
            name.startPosition.row + 1,
            specifierTypeOnly,
          ),
        );
      }
    }
  }

  cache?.set(clause, out);

  return out;
}
