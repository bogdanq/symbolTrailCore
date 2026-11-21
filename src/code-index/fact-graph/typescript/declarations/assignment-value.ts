/** Значение присваивания из декларации TS, включая узел левой части CommonJS. */
import {
  isBinaryExpression,
  isElementAccessExpression,
  isPropertyAccessExpression,
  SyntaxKind,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";

export function assignmentValue(node: TsNode): TsNode | undefined {
  const assignment =
    isPropertyAccessExpression(node) || isElementAccessExpression(node)
      ? node.parent
      : node;

  if (
    !assignment ||
    !isBinaryExpression(assignment) ||
    assignment.operatorToken.kind !== SyntaxKind.EqualsToken ||
    (assignment !== node && assignment.left !== node)
  )
    return undefined;

  return assignment.right;
}

/** Значение вычисляется сейчас, а не внутри отложенной функции или класса. */
function topLevelValue(node: TsNode): boolean {
  let current = node;

  while (current.parent) {
    if (current.parent.kind === SyntaxKind.SourceFile) {
      return (
        current.kind === SyntaxKind.VariableStatement ||
        current.kind === SyntaxKind.ExpressionStatement
      );
    }

    if (
      current.kind === SyntaxKind.FunctionDeclaration ||
      current.kind === SyntaxKind.FunctionExpression ||
      current.kind === SyntaxKind.ArrowFunction ||
      current.kind === SyntaxKind.ClassDeclaration ||
      current.kind === SyntaxKind.ClassExpression
    )
      return false;

    current = current.parent;
  }

  return false;
}

/** Чтение старого значения предшествует линейной записи нового значения в том же файле. */
export function readsBeforeAssignment(
  read: TsNode,
  declaration: TsNode,
): boolean {
  return Boolean(
    read.getSourceFile() === declaration.getSourceFile() &&
    read.getStart() < declaration.getStart() &&
    assignmentValue(declaration) &&
    topLevelValue(read) &&
    topLevelValue(declaration),
  );
}
