/** Статические ключи свойств: отдельная семантика без захвата binding или value. */
import { unwrap, type AstNode } from "./ast.ts";
import type { WalkContext } from "./context.ts";
import { emit } from "./fact-emission.ts";

const PROPERTY_NAMES = new Set([
  "property_identifier",
  "identifier",
  "shorthand_property_identifier",
  "shorthand_property_identifier_pattern",
  "jsx_identifier",
  "jsx_namespace_name",
  "number",
]);

export function emitPropertyKey(
  ctx: WalkContext,
  node: AstNode | null | undefined,
): void {
  if (!node) return;

  const key =
    node.type === "computed_property_name"
      ? unwrap(node.namedChildren[0])
      : node;

  if (!key) return;

  if (
    node.type === "computed_property_name" &&
    key.type !== "string" &&
    key.type !== "number"
  )
    return;

  if (key.type !== "string" && !PROPERTY_NAMES.has(key.type)) return;

  const quoted = key.type === "string" && key.endIndex - key.startIndex > 2;
  const start = key.startIndex + (quoted ? 1 : 0);
  const end = key.endIndex - (quoted ? 1 : 0);

  const name =
    ctx.source?.slice(start, end) ??
    key.text.slice(quoted ? 1 : 0, quoted ? -1 : undefined);

  emit(
    ctx,
    key,
    {
      role: "ref",
      name,
      referenceKind: "property-key",
      name_start: start,
      name_end: end,
    },
    start,
  );
}
