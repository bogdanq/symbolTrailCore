/** Объявление переменной и имена, получившие результат одного вызова. */
import type { Fact } from "../../../../fact-graph/model/types.ts";
import { isFunctionOrClass, unwrap, type AstNode } from "./ast.ts";
import { emitBindings } from "./bindings.ts";
import type { WalkContext } from "./context.ts";
import { emitDecl } from "./fact-emission.ts";
import { takeIdent } from "./taken.ts";
import { walkType } from "./type-position.ts";
import { visitOwnedValue } from "./value-members.ts";

function declareVariable(
  ctx: WalkContext,
  node: AstNode,
  name: AstNode,
  value: AstNode | null,
): Fact | undefined {
  if (name.type !== "identifier") {
    emitBindings(
      ctx,
      name,
      "variable",
    );

    return;
  }

  if (isFunctionOrClass(value)) {
    takeIdent(ctx, name);

    return;
  }

  return emitDecl(
    ctx,
    node,
    name,
    { name: name.text, declKind: "variable" },
  );
}

function initializerCall(
  value: AstNode,
  facts: readonly Fact[],
  first: number,
): number | undefined {
  let node = unwrap(value);

  while (node?.type === "await_expression") {
    node = unwrap(node.namedChildren.find((child) => child.type !== "comment"));
  }

  if (node?.type !== "call_expression") return;

  // Перед внешним вызовом возможны факты типа. Вложенные вызовы не подходят.
  for (let i = first; i < facts.length; i++) {
    const fact = facts[i];

    if (fact?.role !== "call") continue;

    if (fact.call_start === node.startIndex && fact.call_end === node.endIndex)
      return i;

    return;
  }
}

export function visitDeclarator(ctx: WalkContext, node: AstNode) {
  const name = node.childForFieldName("name");
  const value = node.childForFieldName("value");
  const type = node.childForFieldName("type");
  const firstBinding = ctx.facts.length;

  const declaration = name
    ? declareVariable(
        ctx,
        node,
        name,
        value,
      )
    : undefined;

  const bindingsEnd = ctx.facts.length;

  if (name && name.type !== "identifier") ctx.visit(name, node);

  if (type) walkType(ctx, type);

  if (!value) return;

  const firstValue = ctx.facts.length;

  visitOwnedValue(
    ctx,
    value,
    node,
    declaration,
  );

  if (firstBinding === bindingsEnd) return;

  const call = initializerCall(
    value,
    ctx.facts,
    firstValue,
  );

  if (call == null) return;

  for (let i = firstBinding; i < bindingsEnd; i++) {
    const binding = ctx.facts[i];

    if (!binding) continue;

    for (const scope of ctx.bindingScopes.get(binding) ?? []) {
      scope.initializerCall = call;
    }
  }
}
