import { memberName, plainStringFragment } from "./names.ts";
import { unwrap, type AstNode } from "./nodes.ts";

function subscriptKey(index: AstNode | null) {
  const key = unwrap(index);

  if (key?.type === "number" && /^(?:0|[1-9]\d*)$/.test(key.text)) return key;

  return plainStringFragment(key);
}

export function calleeOf(fn: AstNode): {
  name: string;
  object?: string;
  node: AstNode;
  receiver?: AstNode | null;
} | null {
  const cur = unwrap(fn);

  if (!cur) return null;

  if (
    cur.type === "identifier" ||
    cur.type === "jsx_identifier" ||
    cur.type === "super"
  ) {
    return { name: cur.text, node: cur };
  }

  if (cur.type === "import") return { name: "import", node: cur };

  if (
    cur.type === "member_expression" ||
    cur.type === "jsx_member_expression" ||
    cur.type === "subscript_expression"
  ) {
    const subscript = cur.type === "subscript_expression";

    const prop = subscript
      ? subscriptKey(cur.childForFieldName("index"))
      : cur.childForFieldName("property");

    const receiver = cur.childForFieldName("object");
    const obj = unwrap(receiver);
    const name = subscript ? prop?.text : memberName(prop);

    if (!name || !prop) return null;

    const object = objectPath(obj) ?? (subscript ? obj?.text : undefined);

    return object
      ? { name, object, node: prop, receiver }
      : { name, node: prop, receiver };
  }

  return null;
}

export function objectPath(
  node: AstNode | null | undefined,
): string | undefined {
  const cur = unwrap(node);

  if (!cur) return undefined;

  if (
    cur.type === "identifier" ||
    cur.type === "jsx_identifier" ||
    cur.type === "this" ||
    cur.type === "super"
  ) {
    return cur.text;
  }

  if (cur.type === "new_expression") {
    return objectPath(cur.childForFieldName("constructor"));
  }

  if (cur.type === "subscript_expression") return cur.text;

  if (cur.type === "call_expression") {
    const info = calleeOf(
      cur.childForFieldName("function") ?? cur.namedChildren[0],
    );

    if (!info) return undefined;

    return info.object ? `${info.object}.${info.name}` : info.name;
  }

  if (
    cur.type === "member_expression" ||
    cur.type === "jsx_member_expression"
  ) {
    const obj = objectPath(cur.childForFieldName("object"));
    const prop = memberName(cur.childForFieldName("property"));

    if (obj && prop) return `${obj}.${prop}`;

    return prop ?? obj;
  }

  return undefined;
}
