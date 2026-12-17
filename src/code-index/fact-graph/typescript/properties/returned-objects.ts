/** Статические поля прямых возвратов одного тела, до слияния типов в TSC. */
import {
  isArrayLiteralExpression,
  isAsExpression,
  isConditionalExpression,
  isConstTypeReference,
  isObjectLiteralExpression,
  isPropertyAssignment,
  isTypeAssertion,
  SyntaxKind,
  type ArrayLiteralExpression,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import { unwrap } from "../symbols/aliases.ts";
import { staticPropertyName } from "./context.ts";
import { visitReturns } from "./returned/flow.ts";

export type ReturnedProperty = {
  name: TsNode;
  object: TsNode;
  branches?: TsNode[];
};

type Returns = {
  fields: Map<string, ReturnedProperty[]>;
  alternatives: number;
  complete: boolean;
};

const byBody = new WeakMap<TsNode, Returns>();

function eachValue(expression: TsNode, visit: (value: TsNode) => void): void {
  const value = unwrap(expression);

  if (
    (isAsExpression(value) || isTypeAssertion(value)) &&
    isConstTypeReference(value.type)
  )
    return eachValue(value.expression, visit);

  if (isConditionalExpression(value)) {
    eachValue(value.whenTrue, visit);
    eachValue(value.whenFalse, visit);

    return;
  }

  visit(value);
}

function collectValue(result: Returns, expression?: TsNode): void {
  if (!expression) {
    result.alternatives++;

    return;
  }

  eachValue(expression, (value) => collectObject(result, value));
}

function collectObject(result: Returns, value: TsNode): void {
  result.alternatives++;

  if (value.kind === SyntaxKind.NullKeyword) return;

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
      objectField(name, value),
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

function objectField(name: TsNode, object: TsNode): ReturnedProperty {
  const property = name.parent;

  // Ветки одного поля не меняют число возвращённых объектов и наличие соседних полей.
  if (
    !isPropertyAssignment(property) ||
    !isConditionalExpression(unwrap(property.initializer))
  )
    return { name, object };

  const branches: TsNode[] = [];
  eachValue(property.initializer, (value) => branches.push(value));

  return { name, object, branches };
}

function addField(result: Returns, key: string, field: ReturnedProperty): void {
  const sites = result.fields.get(key) ?? [];
  sites.push(field);
  result.fields.set(key, sites);
}

export function returnedObjects(body: TsNode): Returns {
  const cached = byBody.get(body);

  if (cached) return cached;

  const result: Returns = {
    fields: new Map(),
    alternatives: 0,
    complete: true,
  };

  const complete = visitReturns(body, (value) => collectValue(result, value));

  result.complete &&= complete;

  byBody.set(body, result);

  return result;
}
