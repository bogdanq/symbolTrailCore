/** AST-контекст статического ключа: деструктуризация, объект или JSX-атрибут. */
import {
  isAsExpression,
  isBindingElement,
  isComputedPropertyName,
  isGetAccessorDeclaration,
  isIdentifier,
  isJsxAttribute,
  isJsxAttributes,
  isJsxNamespacedName,
  isMethodDeclaration,
  isNoSubstitutionTemplateLiteral,
  isNonNullExpression,
  isNumericLiteral,
  isObjectBindingPattern,
  isObjectLiteralExpression,
  isParenthesizedExpression,
  isPropertyAssignment,
  isSatisfiesExpression,
  isSetAccessorDeclaration,
  isShorthandPropertyAssignment,
  isStringLiteral,
  isTypeAssertion,
  type JsxAttributes,
  type Node as TsNode,
  type ObjectBindingPattern,
  type ObjectLiteralExpression,
} from "../../../ts-runtime/ast.ts";
import type { Fact } from "../../model/types.ts";

export type PropertyContainer =
  ObjectBindingPattern | ObjectLiteralExpression | JsxAttributes;

type PropertyContext = { container: PropertyContainer; name: string };

export function staticPropertyName(
  node: TsNode | undefined,
  computed = false,
): string | undefined {
  if (!node) return undefined;

  if (
    isParenthesizedExpression(node) ||
    isAsExpression(node) ||
    isSatisfiesExpression(node) ||
    isNonNullExpression(node) ||
    isTypeAssertion(node)
  )
    return staticPropertyName(node.expression, computed);

  if (
    (!computed && isIdentifier(node)) ||
    isStringLiteral(node) ||
    isNumericLiteral(node) ||
    isNoSubstitutionTemplateLiteral(node)
  )
    return node.text;

  if (isComputedPropertyName(node))
    return staticPropertyName(node.expression, true);

  if (isJsxNamespacedName(node))
    return `${node.namespace.text}:${node.name.text}`;

  return undefined;
}

function containsName(node: TsNode | undefined, fact: Fact): boolean {
  return (
    node != null &&
    fact.name_start != null &&
    fact.name_end != null &&
    node.getStart() <= fact.name_start &&
    fact.name_end <= node.end
  );
}

export function propertyContext(
  token: TsNode,
  fact: Fact,
): PropertyContext | undefined {
  for (let node: TsNode | undefined = token; node; node = node.parent) {
    const parent = node.parent;

    if (!parent) return undefined;

    let name: TsNode | undefined;
    let container: PropertyContainer | undefined;

    if (
      isBindingElement(parent) &&
      !parent.dotDotDotToken &&
      parent.parent &&
      isObjectBindingPattern(parent.parent)
    ) {
      name = parent.propertyName ?? parent.name;
      container = parent.parent;
    }

    else if (
      (isPropertyAssignment(parent) ||
        isShorthandPropertyAssignment(parent) ||
        isMethodDeclaration(parent) ||
        isGetAccessorDeclaration(parent) ||
        isSetAccessorDeclaration(parent)) &&
      parent.parent &&
      isObjectLiteralExpression(parent.parent)
    ) {
      name = parent.name;
      container = parent.parent;
    }

    else if (
      isJsxAttribute(parent) &&
      parent.parent &&
      isJsxAttributes(parent.parent)
    ) {
      name = parent.name;
      container = parent.parent;
    }

    const property = containsName(name, fact)
      ? staticPropertyName(name)
      : undefined;

    if (container && property != null) return { container, name: property };
  }

  return undefined;
}
