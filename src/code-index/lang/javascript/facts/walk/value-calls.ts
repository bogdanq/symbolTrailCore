/** Обычные вызовы и new: диапазоны, аргументы и обход получателя. */
import { calleeOf, collectArgs, type AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { emit } from "./fact-emission.ts";
import { takeSpan } from "./taken.ts";
import { dynamicImportResult } from "../../parse-dynamic-import.ts";

export function visitCall(ctx: WalkContext, node: AstNode) {
  const isNew = node.type === "new_expression";
  const fnField = isNew ? "constructor" : "function";
  const fn = node.childForFieldName(fnField) ?? node.namedChildren[0] ?? null;
  const info = fn ? calleeOf(fn) : null;
  const argsNode = node.childForFieldName("arguments");
  const typeArgs = node.childForFieldName("type_arguments");
  const args = argsNode?.namedChildren;

  if (info) {
    const nameStart = info.node.startIndex;
    const nameEnd = info.node.endIndex;
    const callStart = node.startIndex;

    emit(
      ctx,
      node,
      {
        role: "call",
        name: info.name,
        name_start: nameStart,
        name_end: nameEnd,
        call_start: callStart,
        call_end: node.endIndex,
        object: info.object,
        args: collectArgs(args),
        isNew: isNew || undefined,
      },
      callStart,
    );

    takeSpan(
      ctx,
      nameStart,
      nameEnd,
    );

    const result =
      info.name === "import" ? dynamicImportResult(node) : undefined;

    const source = result && args?.find((child) => child.type !== "comment");

    if (result && source) {
      emit(
        ctx,
        source,
        {
          role: "ref",
          name: result.name,
          name_start: result.start,
          name_end: result.end,
          access: "read",
        },
      );
    }
  }

  if (fn) {
    if (
      info &&
      (fn.type === "member_expression" || fn.type === "jsx_member_expression")
    ) {
      if (info.receiver) ctx.visit(info.receiver, fn);
    }

    else if (
      !info ||
      (fn.type !== "identifier" &&
        fn.type !== "jsx_identifier" &&
        fn.type !== "super" &&
        fn.type !== "import")
    )
      ctx.visit(fn, node);
  }

  if (typeArgs) ctx.visit(typeArgs, node);

  if (argsNode && args) {
    for (const child of args) ctx.visit(child, argsNode);
  }
}
