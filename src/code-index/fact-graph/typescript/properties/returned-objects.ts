/** Статические поля прямых возвратов одного тела, до слияния типов в TSC. */
import {
  isArrayLiteralExpression,
  isAsExpression,
  isBlock,
  isBreakStatement,
  isConditionalExpression,
  isConstTypeReference,
  isFunctionLike,
  isIfStatement,
  isObjectLiteralExpression,
  isReturnStatement,
  isSwitchStatement,
  isTypeAssertion,
  SyntaxKind,
  type ArrayLiteralExpression,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import { unwrap } from "../symbols/aliases.ts";
import { staticPropertyName } from "./context.ts";

type Field = { name: TsNode; object: TsNode };

type Returns = {
  fields: Map<string, Field[]>;
  alternatives: number;
  complete: boolean;
};

const byBody = new WeakMap<TsNode, Returns>();
const NEXT = 1;
const BREAK = 2;

function collectValue(result: Returns, expression?: TsNode): void {
  const value = expression && unwrap(expression);

  if (
    value &&
    (isAsExpression(value) || isTypeAssertion(value)) &&
    isConstTypeReference(value.type)
  )
    return collectValue(result, value.expression);

  if (value && isConditionalExpression(value)) {
    collectValue(result, value.whenTrue);
    collectValue(result, value.whenFalse);

    return;
  }

  result.alternatives++;

  if (!value || value.kind === SyntaxKind.NullKeyword) return;

  if (isArrayLiteralExpression(value)) return collectArray(result, value);

  if (!isObjectLiteralExpression(value)) {
    result.complete = false;

    return;
  }

  // Spread или вычисляемый ключ может перезаписать любое поле объекта.
  const fields = new Map<string, TsNode>();

  for (const property of value.properties) {
    const key = staticPropertyName(property.name);

    if (!property.name || key == null) {
      result.complete = false;

      return;
    }

    fields.set(key, property.name);
  }

  for (const [key, name] of fields)
    addField(
      result,
      key,
      { name, object: value },
    );
}

function collectArray(result: Returns, array: ArrayLiteralExpression): void {
  for (const [index, item] of array.elements.entries()) {
    // После spread позиция следующего элемента неизвестна.
    if (item.kind === SyntaxKind.SpreadElement) {
      result.complete = false;

      return;
    }

    if (item.kind === SyntaxKind.OmittedExpression) continue;

    addField(
      result,
      String(index),
      { name: unwrap(item), object: array },
    );
  }
}

function addField(result: Returns, key: string, field: Field): void {
  const sites = result.fields.get(key) ?? [];
  sites.push(field);
  result.fields.set(key, sites);
}

function containsReturn(node: TsNode): boolean {
  if (isFunctionLike(node)) return false;

  return isReturnStatement(node) || node.forEachChild(containsReturn) === true;
}

function statements(result: Returns, nodes: readonly TsNode[]): number {
  let flow = NEXT;

  for (const node of nodes) {
    if (!(flow & NEXT)) break;

    flow = (flow & BREAK) | statement(result, node);
  }

  return flow;
}

/** Учитываем проход в следующий case и выход из switch, пропускаем вложенные функции. */
function statement(result: Returns, node: TsNode): number {
  if (isReturnStatement(node)) {
    collectValue(result, node.expression);

    return 0;
  }

  if (isBlock(node)) return statements(result, node.statements);

  if (isIfStatement(node)) {
    const positive = statement(result, node.thenStatement);

    const negative = node.elseStatement
      ? statement(result, node.elseStatement)
      : NEXT;

    return positive | negative;
  }

  if (isSwitchStatement(node)) {
    let hasDefault = false;
    let exits = 0;

    for (const clause of node.caseBlock.clauses) {
      hasDefault ||= clause.kind === SyntaxKind.DefaultClause;
      exits = (exits & BREAK) | statements(result, clause.statements);
    }

    return !hasDefault || exits ? NEXT : 0;
  }

  if (isBreakStatement(node) && !node.label) return BREAK;

  if (node.kind === SyntaxKind.ThrowStatement) return 0;

  // В циклах, try и помеченных блоках могут быть другие пути возврата.
  switch (node.kind) {
    case SyntaxKind.ForStatement:
    case SyntaxKind.ForInStatement:
    case SyntaxKind.ForOfStatement:
    case SyntaxKind.DoStatement:
    case SyntaxKind.WhileStatement:
    case SyntaxKind.TryStatement:
    case SyntaxKind.WithStatement:
    case SyntaxKind.LabeledStatement:
      if (containsReturn(node)) result.complete = false;
  }

  return NEXT;
}

export function returnedObjects(body: TsNode): Returns {
  const cached = byBody.get(body);

  if (cached) return cached;

  const result: Returns = {
    fields: new Map(),
    alternatives: 0,
    complete: true,
  };

  if (!isBlock(body)) collectValue(result, body);

  else if (statements(result, body.statements) & NEXT) collectValue(result);

  byBody.set(body, result);

  return result;
}
