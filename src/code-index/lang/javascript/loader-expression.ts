/** Возвращаемое значение inline-загрузчика без разрешения фабрики и экспортов. */
import type Parser from "tree-sitter";
import { FUNCTION_NODES, unwrap } from "./facts/walk/ast.ts";

/** Внешняя синтаксическая обёртка того же значения: скобки, as, satisfies. */
export function outerExpression(node: Parser.SyntaxNode): Parser.SyntaxNode {
  let value = node;

  while (value.parent && unwrap(value.parent)?.id === unwrap(value)?.id)
    value = value.parent;

  return value;
}

/** Возвращённый import → inline-загрузчик; ветвления не дают единственной цели binding. */
export function returnedLoader(call: Parser.SyntaxNode):
  | {
      loader: Parser.SyntaxNode;
      direct: boolean;
    }
  | undefined {
  let value = call;
  let direct = true;

  while (value.parent) {
    const parent = value.parent;

    if (
      unwrap(parent)?.id === unwrap(value)?.id ||
      parent.type === "await_expression"
    ) {
      value = parent;
      continue;
    }

    if (
      parent.type === "ternary_expression" &&
      parent.childForFieldName("condition")?.id !== value.id
    ) {
      direct = false;
      value = parent;
      continue;
    }

    if (
      parent.type === "arrow_function" &&
      parent.childForFieldName("body")?.id === value.id
    )
      return { loader: outerExpression(parent), direct };

    if (parent.type === "return_statement") {
      let owner = parent.parent;

      while (
        owner &&
        !FUNCTION_NODES.has(owner.type) &&
        owner.type !== "method_definition"
      )
        owner = owner.parent;

      if (
        !owner ||
        (owner.type !== "arrow_function" &&
          owner.type !== "function_expression")
      )
        return undefined;

      const body = owner
        ?.childForFieldName("body")
        ?.namedChildren.filter((node) => node.type !== "comment");

      return {
        loader: outerExpression(owner),
        direct: direct && body?.length === 1 && body[0]?.id === parent.id,
      };
    }

    break;
  }

  return undefined;
}
