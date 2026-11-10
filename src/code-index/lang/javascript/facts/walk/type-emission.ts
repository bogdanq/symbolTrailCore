/** Type-ссылка с точным диапазоном и защитой от повторной записи. */
import type { AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { emit } from "./fact-emission.ts";
import { isTaken, takeSpan } from "./taken.ts";

export function emitType(ctx: WalkContext, node: AstNode, object?: string) {
  const start = node.startIndex;
  const end = node.endIndex;

  if (
    isTaken(
      ctx,
      node,
      start,
      end,
    )
  )
    return;

  const parentType = node.parent?.type;

  if (parentType === "import_specifier" || parentType === "export_specifier")
    return;

  let parent = node.parent;

  while (parent && parent.type !== "type_arguments") {
    if (parent.type === "type_query") {
      ctx.valueTypes.push(start);

      break;
    }

    parent = parent.parent;
  }

  emit(
    ctx,
    node,
    {
      role: "type",
      name: ctx.source?.slice(start, end) ?? node.text,
      name_start: start,
      name_end: end,
      object,
    },
    start,
  );

  takeSpan(
    ctx,
    start,
    end,
  );
}
