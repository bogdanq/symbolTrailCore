import {
  getJSDocReturnType,
  getJSDocType,
  isArrayBindingPattern,
  isArrowFunction,
  isBindingElement,
  isElementAccessExpression,
  isFunctionDeclaration,
  isFunctionExpression,
  isIdentifier,
  isMethodDeclaration,
  isPropertyAccessExpression,
  isShorthandPropertyAssignment,
  isVariableDeclaration,
  SyntaxKind,
  type Node as TsNode,
} from "../../../../ts-runtime/ast.ts";
import { originFileOfAbs } from "../../../semantic/session.ts";
import type { FollowedTargetContext } from "../../resolution/followed-target.ts";
import { aliasedSymbol, unwrap } from "../../symbols/aliases.ts";
import { unwrittenSymbol } from "../../symbols/writes.ts";
import { staticPropertyName } from "../context.ts";

export type FieldSource = {
  receiver: TsNode;
  name: string;
  // Промежуточное извлечение требует проверки записей и допускает кэширование.
  extraction?: TsNode;
};

export function untypedInitializer(node: TsNode) {
  if (!isVariableDeclaration(node) || node.type || getJSDocType(node))
    return undefined;

  return node.initializer;
}

export function factoryBody(fn: TsNode | undefined) {
  if (
    !fn ||
    !(
      isFunctionDeclaration(fn) ||
      isFunctionExpression(fn) ||
      isMethodDeclaration(fn) ||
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

export function stableValue(context: FollowedTargetContext, node: TsNode) {
  const { session, factsMap } = context;
  const { project } = session;
  let value = unwrap(node);
  const seen = new Set<number>();

  // followSymbol пропускает промежуточные переменные с явным контрактом.
  while (isIdentifier(value)) {
    const raw = isShorthandPropertyAssignment(value.parent)
      ? project.checker.getShorthandAssignmentValueSymbol(value.parent)
      : project.checker.getSymbolAtLocation(value);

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

    const initializer = untypedInitializer(declaration);

    if (!initializer) return undefined;

    seen.add(symbol.id);
    value = unwrap(initializer);
  }

  return value;
}

export function bindingSource(
  element: TsNode | undefined,
): FieldSource | undefined {
  if (
    !element ||
    !isBindingElement(element) ||
    !isIdentifier(element.name) ||
    element.initializer ||
    element.dotDotDotToken
  )
    return undefined;

  const receiver = untypedInitializer(element.parent.parent);

  if (!receiver) return undefined;

  const array = isArrayBindingPattern(element.parent);

  const key = array
    ? element.parent.elements.indexOf(element)
    : staticPropertyName(element.propertyName ?? element.name);

  if (key == null || key === -1) return undefined;

  return {
    receiver,
    name: String(key),
    extraction: element,
  };
}

export function memberSource(access: TsNode): FieldSource | undefined {
  if (!isPropertyAccessExpression(access) && !isElementAccessExpression(access))
    return undefined;

  const name = isElementAccessExpression(access)
    ? staticPropertyName(access.argumentExpression, true)
    : access.name.text;

  if (name == null) return undefined;

  return {
    receiver: access.expression,
    name,
    extraction: access,
  };
}
