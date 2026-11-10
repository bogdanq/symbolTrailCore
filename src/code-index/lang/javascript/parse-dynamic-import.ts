/** `import("./x")` → source. specifiers как у opaque require — `["*"]`. */
import type Parser from "tree-sitter";
import { stripQuotes } from "./strip-quotes";
import type { ImportLoaderResult } from "../../file-graph/types.ts";
import { unwrap } from "./facts/walk/ast.ts";
import { outerExpression, returnedLoader } from "./loader-expression.ts";

export function dynamicImportSource(call: Parser.SyntaxNode): string | null {
  const fn = call.childForFieldName("function");

  if (!fn || fn.type !== "import") return null;

  const args = call.childForFieldName("arguments");
  const arg = args?.namedChildren.find((child) => child.type !== "comment");

  return arg?.type === "string" ? stripQuotes(arg.text) : null;
}

/** Сырой контекст результата загрузчика; экспорты и React.lazy проверяет fact-graph. */
export function dynamicImportResult(
  call: Parser.SyntaxNode,
): ImportLoaderResult | undefined {
  if (!dynamicImportSource(call)) return undefined;

  const returned = returnedLoader(call);

  if (!returned) return undefined;

  const { loader, direct } = returned;

  const args = loader.parent;
  const factory = args?.parent;
  const callee = unwrap(factory?.childForFieldName("function"));
  const member = callee?.type === "member_expression";
  const local = member ? callee.childForFieldName("object") : callee;

  if (
    factory?.type !== "call_expression" ||
    local?.type !== "identifier" ||
    args?.namedChildren.find((node) => node.type !== "comment")?.id !==
      loader.id
  )
    return undefined;

  const source = call
    .childForFieldName("arguments")
    ?.namedChildren.find((node) => node.type !== "comment");

  if (!source) return undefined;

  const { startIndex: start, endIndex: end, text: name } = source;

  const declaration = outerExpression(factory).parent;

  const bindingEnd =
    direct &&
    declaration?.type === "variable_declarator" &&
    declaration.childForFieldName("name")?.type === "identifier" &&
    declaration.parent?.childForFieldName("kind")?.type === "const"
      ? declaration.endIndex
      : undefined;

  return {
    start,
    end,
    name,
    factory: {
      name: local.text,
      start: local.startIndex,
      ...(member ? { member: callee.childForFieldName("property")?.text } : {}),
    },
    ...(bindingEnd != null ? { bindingEnd } : {}),
  };
}
