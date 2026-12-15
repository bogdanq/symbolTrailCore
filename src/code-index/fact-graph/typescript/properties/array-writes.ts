/** Позиция в массиве может измениться без переприсваивания самой переменной. */
import {
  isBinaryExpression,
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isParenthesizedExpression,
  isPrefixUnaryExpression,
  isPropertyAccessExpression,
  SyntaxKind,
  type Node as TsNode,
  type SourceFile,
} from "../../../ts-runtime/ast.ts";
import { createSessionMemo } from "../../semantic/memo.ts";
import type { FollowedTargetContext } from "../resolution/followed-target.ts";
import { followSymbol, unwrap } from "../symbols/aliases.ts";
import { staticPropertyName } from "./context.ts";

const mutators = new Set([
  "copyWithin",
  "fill",
  "pop",
  "push",
  "reverse",
  "shift",
  "sort",
  "splice",
  "unshift",
]);

const writes = createSessionMemo(() => new WeakMap<SourceFile, Set<number>>());

function changedReceiver(node: TsNode) {
  if (!isElementAccessExpression(node) && !isPropertyAccessExpression(node))
    return undefined;

  let expression: TsNode = node;

  while (isParenthesizedExpression(expression.parent))
    expression = expression.parent;

  const parent = expression.parent;

  if (
    (isBinaryExpression(parent) &&
      parent.left === expression &&
      parent.operatorToken.kind >= SyntaxKind.FirstAssignment &&
      parent.operatorToken.kind <= SyntaxKind.LastAssignment) ||
    parent.kind === SyntaxKind.DeleteExpression ||
    parent.kind === SyntaxKind.PostfixUnaryExpression ||
    (isPrefixUnaryExpression(parent) &&
      (parent.operator === SyntaxKind.PlusPlusToken ||
        parent.operator === SyntaxKind.MinusMinusToken))
  )
    return node.expression;

  if (!isCallExpression(parent) || parent.expression !== expression)
    return undefined;

  const key = isElementAccessExpression(node)
    ? staticPropertyName(node.argumentExpression, true)
    : node.name.text;

  return key && mutators.has(key) ? node.expression : undefined;
}

function receiverId(context: FollowedTargetContext, node: TsNode) {
  const value = unwrap(node);

  if (!isIdentifier(value)) return undefined;

  const { session, aliases } = context;
  const symbol = session.project.checker.getSymbolAtLocation(value);

  if (!symbol) return undefined;

  return followSymbol(
    session,
    symbol,
    aliases,
  ).id;
}

export function arrayChanged(context: FollowedTargetContext, receiver: TsNode) {
  const id = receiverId(context, receiver);

  if (id == null) return false;

  const source = receiver.getSourceFile();
  const cache = writes(context.session);
  const known = cache.get(source);

  if (known) return known.has(id);

  const changed = new Set<number>();

  function visit(node: TsNode): void {
    const target = changedReceiver(node);

    if (target) {
      const owner = receiverId(context, target);

      if (owner != null) changed.add(owner);
    }

    node.forEachChild(visit);
  }

  visit(source);
  cache.set(source, changed);

  return changed.has(id);
}
