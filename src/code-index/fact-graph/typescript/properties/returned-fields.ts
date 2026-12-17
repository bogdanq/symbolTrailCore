import {
  isCallExpression,
  isConditionalExpression,
  isIdentifier,
  isObjectLiteralExpression,
  isVariableDeclaration,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import type { Symbol } from "../../../ts-runtime/sync.ts";
import { createSessionMemo } from "../../semantic/memo.ts";
import type { FollowedTargetContext } from "../resolution/followed-target.ts";
import { unwrap } from "../symbols/aliases.ts";
import { returnedObjects } from "./returned-objects.ts";
import {
  bindingSource,
  factoryBody,
  memberSource,
  stableValue,
  untypedInitializer,
  type FieldSource,
} from "./returned/sources.ts";
import {
  selectField,
  type FieldStep,
  type ReceiverValues,
  type ReturnedField,
} from "./returned/selection.ts";

export type { ReturnedField };

const fields = createSessionMemo(
  () => new WeakMap<TsNode, ReturnedField | undefined>(),
);

function conditionalObject(value: TsNode, key: string) {
  if (isConditionalExpression(value)) return value;

  if (!isObjectLiteralExpression(value)) return undefined;

  // Обычные поля локальных объектов уже разрешает TypeScript.
  return returnedObjects(value).fields.get(key)?.[0]?.branches
    ? value
    : undefined;
}

function nestedValues(
  context: FollowedTargetContext,
  field: ReturnedField,
  expression: TsNode,
): ReceiverValues {
  const values = new Set<TsNode>();
  const called = isCallExpression(expression);
  let { complete } = field;

  for (const site of field.sites) {
    const value = stableValue(context, site.value);
    const receiver = called ? factoryBody(value) : value;

    if (receiver) values.add(receiver);

    else complete = false;
  }

  return { values, complete, mayBeAbsent: field.mayBeAbsent };
}

function fieldPath(context: FollowedTargetContext, source: FieldSource) {
  const cache = fields(context.session);
  const steps: FieldStep[] = [];

  while (true) {
    const { extraction } = source;

    if (extraction && cache.has(extraction)) {
      const field = cache.get(extraction);

      return field && { steps, field };
    }

    // Повторный вход до завершения пути означает цикл.
    if (extraction) cache.set(extraction, undefined);

    const expression = stableValue(context, source.receiver);

    if (!expression) return undefined;

    steps.push({ source, expression });

    const called = isCallExpression(expression);

    const value = called
      ? stableValue(context, expression.expression)
      : expression;

    if (!value) return undefined;

    const parent = bindingSource(value) ?? memberSource(value);

    if (parent) {
      source = parent;
      continue;
    }

    const root = called
      ? factoryBody(value)
      : conditionalObject(value, source.name);

    if (!root) return undefined;

    const input = { values: [root], complete: true, mayBeAbsent: false };

    return { steps, input };
  }
}

function resolveField(context: FollowedTargetContext, source: FieldSource) {
  const path = fieldPath(context, source);

  if (!path) return undefined;

  const cache = fields(context.session);
  let field = path.field;

  // Сигнатура TS может объединить разные функции с одинаковым типом.
  for (const step of path.steps.reverse()) {
    const input = field
      ? nestedValues(
          context,
          field,
          step.expression,
        )
      : path.input;

    if (!input) return undefined;

    field = selectField(
      context,
      step,
      input,
    );

    if (!field) return undefined;

    if (step.source.extraction) cache.set(step.source.extraction, field);
  }

  return field;
}

export function returnedField(
  context: FollowedTargetContext,
  receiver: TsNode,
  name: string,
) {
  return resolveField(context, { receiver, name });
}

export function destructuredField(context: FollowedTargetContext, raw: Symbol) {
  let element = raw.valueDeclaration?.resolve(context.session.project);

  if (element && isVariableDeclaration(element)) {
    const initializer = untypedInitializer(element);

    if (!initializer || !isIdentifier(unwrap(initializer))) return undefined;

    element = stableValue(context, initializer);
  }

  const source = bindingSource(element);

  return source && resolveField(context, source);
}
