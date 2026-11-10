import {
  isBinaryExpression,
  isElementAccessExpression,
  isIdentifier,
  isPropertyAccessExpression,
  isPropertyDeclaration,
  isMethodDeclaration,
  isGetAccessorDeclaration,
  isSetAccessorDeclaration,
  isStringLiteral,
  SyntaxKind,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";

function isInstanceProperty(node: TsNode, name: string): boolean {
  if (isPropertyDeclaration(node)) {
    return isIdentifier(node.name) && node.name.text === name;
  }

  if (
    !isBinaryExpression(node) ||
    node.operatorToken.kind !== SyntaxKind.EqualsToken
  )
    return false;

  const left = node.left;

  const member = isPropertyAccessExpression(left)
    ? left.name.text
    : isElementAccessExpression(left) &&
        isStringLiteral(left.argumentExpression)
      ? left.argumentExpression.text
      : undefined;

  return (
    (isPropertyAccessExpression(left) || isElementAccessExpression(left)) &&
    left.expression.kind === SyntaxKind.ThisKeyword &&
    member === name
  );
}

/** Несколько this.x = ... в одном классе объявляют один binding, а не union. */
export function classPropertyOwner(
  node: TsNode,
  name: string,
): string | undefined {
  if (!isInstanceProperty(node, name)) return undefined;

  for (let owner: TsNode | undefined = node; owner; owner = owner.parent) {
    const parent = owner.parent;

    if (
      isPropertyDeclaration(owner) ||
      isMethodDeclaration(owner) ||
      isGetAccessorDeclaration(owner) ||
      isSetAccessorDeclaration(owner) ||
      owner.kind === SyntaxKind.Constructor
    ) {
      if (
        !parent ||
        (parent.kind !== SyntaxKind.ClassDeclaration &&
          parent.kind !== SyntaxKind.ClassExpression)
      )
        return undefined;

      const modifiers =
        isPropertyDeclaration(owner) ||
        isMethodDeclaration(owner) ||
        isGetAccessorDeclaration(owner) ||
        isSetAccessorDeclaration(owner)
          ? owner.modifiers
          : undefined;

      const isStatic = modifiers?.some(
        (modifier) => modifier.kind === SyntaxKind.StaticKeyword,
      );

      return JSON.stringify([
        parent.getSourceFile().fileName,
        parent.getStart(),
        parent.end,
        Boolean(isStatic),
      ]);
    }

    if (
      owner.kind === SyntaxKind.FunctionDeclaration ||
      owner.kind === SyntaxKind.FunctionExpression ||
      owner.kind === SyntaxKind.ClassDeclaration ||
      owner.kind === SyntaxKind.ClassExpression
    )
      return undefined;
  }

  return undefined;
}
