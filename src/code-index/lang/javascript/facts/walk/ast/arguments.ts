import { unwrap, type AstNode } from "./nodes.ts";

export function isIntrinsicJsx(name: string): boolean {
  return (
    name.length > 0 && name[0] === name[0].toLowerCase() && !name.includes(".")
  );
}

export function collectArgs(
  args: readonly AstNode[] | undefined,
): string[] | undefined {
  if (!args) return undefined;

  const names: string[] = [];

  for (const child of args) {
    if (child.type === "spread_element") continue;

    const cur = unwrap(child);

    if (cur?.type === "identifier") names.push(cur.text);
  }

  return names.length ? names : undefined;
}

/** Значения пропсов компонента: те же идентификаторы, что `collectArgs`. Spread — соседний `jsx_expression`, не атрибут. */
export function collectJsxArgs(node: AstNode): string[] | undefined {
  const names: string[] = [];

  for (const child of node.namedChildren) {
    if (child.type !== "jsx_attribute") continue;

    const ident = jsxAttrIdent(child);

    if (ident) names.push(ident);
  }

  return names.length ? names : undefined;
}

function jsxAttrIdent(attr: AstNode): string | undefined {
  for (const part of attr.namedChildren) {
    if (
      part.type === "property_identifier" ||
      part.type === "jsx_namespace_name"
    ) {
      continue;
    }

    const inner = part.type === "jsx_expression" ? part.namedChildren[0] : part;
    const cur = unwrap(inner);

    if (cur?.type === "identifier") return cur.text;
  }

  return undefined;
}
