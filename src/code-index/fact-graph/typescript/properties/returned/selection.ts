import {
  isArrayBindingPattern,
  isArrayLiteralExpression,
  isMethodDeclaration,
  isPropertyAssignment,
  type Node as TsNode,
} from "../../../../ts-runtime/ast.ts";
import { SymbolFlags, type Symbol } from "../../../../ts-runtime/sync.ts";
import type { TscSession } from "../../../semantic/session.ts";
import type { FollowedTargetContext } from "../../resolution/followed-target.ts";
import { unwrittenSymbol } from "../../symbols/writes.ts";
import { arrayChanged } from "../array-writes.ts";
import { returnedObjects, type ReturnedProperty } from "../returned-objects.ts";
import { unwrittenValue } from "../values.ts";
import type { FieldSource } from "./sources.ts";

type FieldSite = { value: TsNode; symbol: Symbol | undefined };

export type ReturnedField = {
  sites: readonly FieldSite[];
  complete: boolean;
  mayBeAbsent: boolean;
};

export type FieldStep = { source: FieldSource; expression: TsNode };

export type ReceiverValues = {
  values: Iterable<TsNode>;
  complete: boolean;
  mayBeAbsent: boolean;
};

function fieldValue(name: TsNode) {
  const property = name.parent;

  if (isPropertyAssignment(property)) return property.initializer;

  return isMethodDeclaration(property) ? property : name;
}

function resolveSites(
  session: TscSession,
  properties: ReturnedProperty[],
  checkWrites: boolean,
) {
  const sites: FieldSite[] = [];
  let complete = true;

  for (const { name, branches } of properties) {
    const symbol = session.project.checker.getSymbolAtLocation(name);

    // Геттер вызывается при чтении поля и не является извлечённой функцией.
    if (!symbol || symbol.flags & SymbolFlags.Accessor) {
      complete = false;
      continue;
    }

    if (checkWrites && !unwrittenSymbol(session, symbol)) return undefined;

    if (!branches) {
      sites.push({ value: fieldValue(name), symbol });
      continue;
    }

    for (const value of branches)
      sites.push({ value, symbol: unwrittenValue(session, value) });
  }

  return { sites, complete };
}

function collectProperties(source: FieldSource, input: ReceiverValues) {
  const arrayBinding =
    source.extraction && isArrayBindingPattern(source.extraction.parent);

  const properties: ReturnedProperty[] = [];
  let { complete } = input;
  let alternatives = 0;
  let hasArray = false;

  for (const value of input.values) {
    const result = returnedObjects(value);
    alternatives += result.alternatives;
    complete &&= result.complete;

    for (const site of result.fields.get(source.name) ?? []) {
      if (isArrayLiteralExpression(site.object)) hasArray = true;

      else if (arrayBinding) continue;

      properties.push(site);
    }
  }

  return { properties, alternatives, complete, hasArray };
}

export function selectField(
  context: FollowedTargetContext,
  step: FieldStep,
  input: ReceiverValues,
): ReturnedField | undefined {
  const { source, expression } = step;
  const { receiver, name, extraction } = source;
  const { session } = context;

  const { properties, alternatives, complete, hasArray } = collectProperties(
    source,
    input,
  );

  if (!properties.length || (hasArray && arrayChanged(context, receiver)))
    return undefined;

  // Обычное одиночное свойство уже разрешает TypeScript. Для T[] позиция теряется.
  const ordinaryProperty = !extraction && !hasArray;

  if (
    ordinaryProperty &&
    alternatives === 1 &&
    complete &&
    !properties[0].branches
  )
    return undefined;

  let mayBeAbsent = properties.length < alternatives;
  let selected = properties;
  const checker = session.project.checker;

  const narrowed =
    expression !== receiver && checker.getTypeAtLocation(receiver);

  // Проверка наличия поля не различает две реализации с одинаковым типом.
  if (narrowed && narrowed.id !== checker.getTypeAtLocation(expression).id) {
    selected = properties.filter(({ object }) =>
      checker.isTypeAssignableTo(checker.getTypeAtLocation(object), narrowed),
    );

    if (
      !selected.length ||
      (selected.length === 1 && ordinaryProperty && !selected[0].branches)
    )
      return undefined;

    const property = checker.getPropertyOfType(narrowed, name);

    if (property && !(property.flags & SymbolFlags.Optional))
      mayBeAbsent = false;
  }

  const resolved = resolveSites(
    session,
    selected,
    extraction != null,
  );

  if (!resolved) return undefined;

  return {
    sites: resolved.sites,
    complete: complete && resolved.complete,
    mayBeAbsent: mayBeAbsent || input.mayBeAbsent,
  };
}
