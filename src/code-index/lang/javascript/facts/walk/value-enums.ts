/** Enum и его члены имеют отдельные области видимости имён. */
import { childOfType, signatureOf, type AstNode } from "./ast.ts";
import { withParent, type WalkContext } from "./context.ts";
import { emitDecl } from "./fact-emission.ts";

function visitEnumMember(ctx: WalkContext, node: AstNode, body: AstNode) {
  const nameNode =
    node.type === "enum_assignment"
      ? node.childForFieldName("name")
      : node.type === "property_identifier" || node.type === "string"
        ? node
        : undefined;

  if (!nameNode) return;

  const name =
    nameNode.type === "string" ? nameNode.text.slice(1, -1) : nameNode.text;

  const declaration = emitDecl(
    ctx,
    node,
    nameNode,
    { name, declKind: "variable" },
  );

  // Голое имя члена внутри enum уточняет TS; внешний binding его не замещает.
  ctx.unindexedBindings.push({
    name,
    start: body.startIndex,
    end: body.endIndex,
    space: "value",
  });

  const value = node.childForFieldName("value");

  if (value)
    withParent(
      ctx,
      declaration,
      () => ctx.visit(value, node),
    );
}

export function visitEnum(ctx: WalkContext, node: AstNode) {
  const nameNode =
    node.childForFieldName("name") ?? childOfType(node, "identifier");

  const name = nameNode?.text ?? "anonymous";

  const decl = emitDecl(
    ctx,
    node,
    nameNode,
    {
      name,
      declKind: "type",
      signature: signatureOf(node, ctx.source),
    },
  );

  withParent(
    ctx,
    decl,
    () => {
      const body =
        node.childForFieldName("body") ?? childOfType(node, "enum_body");

      if (body) {
        for (const member of body.namedChildren)
          visitEnumMember(
            ctx,
            member,
            body,
          );
      }
    },
  );
}
