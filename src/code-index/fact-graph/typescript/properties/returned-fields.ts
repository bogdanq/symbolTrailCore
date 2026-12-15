/** Выбираем только те возвраты фабрики, которые согласуются с типом получателя. */
import {
  getJSDocReturnType,
  getJSDocType,
  isArrayBindingPattern,
  isArrayLiteralExpression,
  isArrowFunction,
  isBindingElement,
  isCallExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isVariableDeclaration,
  SyntaxKind,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import { originFileOfAbs } from "../../semantic/session.ts";
import type { FollowedTargetContext } from "../resolution/followed-target.ts";
import { aliasedSymbol, unwrap } from "../symbols/aliases.ts";
import { unwrittenSymbol } from "../symbols/writes.ts";
import { arrayChanged } from "./array-writes.ts";
import { staticPropertyName } from "./context.ts";
import { returnedObjects } from "./returned-objects.ts";

export type ReturnedField = {
  sites: readonly { name: TsNode }[];
  complete: boolean;
  mayBeAbsent: boolean;
};

function stableValue(context: FollowedTargetContext, node: TsNode) {
  const { session, factsMap } = context;
  const { project } = session;
  let value = unwrap(node);
  const seen = new Set<number>();

  // followSymbol пропускает промежуточные переменные с явным контрактом.
  while (isIdentifier(value)) {
    const raw = project.checker.getSymbolAtLocation(value);

    if (!raw) return undefined;

    const symbol = aliasedSymbol(session, raw);
    const handle = symbol.valueDeclaration;

    if (
      !handle ||
      seen.has(symbol.id) ||
      symbol.declarations.length !== 1 ||
      !unwrittenSymbol(session, symbol) ||
      !originFileOfAbs(
        session,
        factsMap,
        handle.path,
      )
    )
      return undefined;

    const declaration = handle.resolve(project);

    if (!declaration || !isVariableDeclaration(declaration)) return declaration;

    if (
      declaration.type ||
      getJSDocType(declaration) ||
      !declaration.initializer
    )
      return undefined;

    seen.add(symbol.id);
    value = unwrap(declaration.initializer);
  }

  return value;
}

function factoryBody(context: FollowedTargetContext, expression: TsNode) {
  const fn = stableValue(context, expression);

  if (
    !fn ||
    !(
      isFunctionDeclaration(fn) ||
      isFunctionExpression(fn) ||
      isArrowFunction(fn)
    ) ||
    !fn.body ||
    fn.type ||
    fn.asteriskToken ||
    fn.modifiers?.some(
      (modifier) => modifier.kind === SyntaxKind.AsyncKeyword,
    ) ||
    getJSDocReturnType(fn)
  )
    return undefined;

  return fn.body;
}

export function returnedField(
  context: FollowedTargetContext,
  receiver: TsNode,
  name: string,
  pattern?: "object" | "array",
): ReturnedField | undefined {
  const factory = stableValue(context, receiver);

  if (!factory || !isCallExpression(factory)) return undefined;

  const body = factoryBody(context, factory.expression);

  if (!body) return undefined;

  const result = returnedObjects(body);
  let sites = result.fields.get(name);

  if (!sites) return undefined;

  if (pattern === "array") {
    sites = sites.filter(({ object }) => isArrayLiteralExpression(object));

    if (!sites.length) return undefined;
  }

  const array =
    pattern === "array" ||
    sites.some(({ object }) => isArrayLiteralExpression(object));

  if (array && arrayChanged(context, receiver)) return undefined;

  // Тип T[] не сохраняет соответствие между позицией и функцией.
  const ordinaryProperty = !pattern && !array;

  if (ordinaryProperty && result.alternatives === 1 && result.complete)
    return undefined;

  let mayBeAbsent = sites.length < result.alternatives;

  // Проверка наличия поля не различает две реализации с одинаковым типом.
  if (factory !== receiver) {
    const checker = context.session.project.checker;
    const narrowed = checker.getTypeAtLocation(receiver);

    if (narrowed.id !== checker.getTypeAtLocation(factory).id) {
      sites = sites.filter(({ object }) =>
        checker.isTypeAssignableTo(checker.getTypeAtLocation(object), narrowed),
      );

      // При деструктуризации обычный путь TypeScript видит только локальную переменную.
      if (!sites.length || (sites.length === 1 && ordinaryProperty))
        return undefined;

      const property = checker.getPropertyOfType(narrowed, name);

      if (property && !(property.flags & SymbolFlags.Optional))
        mayBeAbsent = false;
    }
  }

  return { sites, complete: result.complete, mayBeAbsent };
}

export function destructuredField(context: FollowedTargetContext, raw: Symbol) {
  const element = raw.valueDeclaration?.resolve(context.session.project);

  if (
    !element ||
    !isBindingElement(element) ||
    !isIdentifier(element.name) ||
    element.initializer ||
    element.dotDotDotToken
  )
    return undefined;

  const declaration = element.parent.parent;

  if (
    !isVariableDeclaration(declaration) ||
    declaration.type ||
    getJSDocType(declaration) ||
    !declaration.initializer
  )
    return undefined;

  const array = isArrayBindingPattern(element.parent);

  const key = array
    ? element.parent.elements.indexOf(element)
    : staticPropertyName(element.propertyName ?? element.name);

  if (key == null || key === -1) return undefined;

  return returnedField(
    context,
    declaration.initializer,
    String(key),
    array ? "array" : "object",
  );
}
