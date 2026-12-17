import {
  isBlock,
  isBreakStatement,
  isFunctionLike,
  isIfStatement,
  isReturnStatement,
  isSwitchStatement,
  SyntaxKind,
  type Node as TsNode,
} from "../../../../ts-runtime/ast.ts";

const Flow = {
  Stop: 0,
  Next: 1,
  Break: 2,
} as const;

type ReturnVisitor = {
  visit: (expression?: TsNode) => void;
  complete: boolean;
};

function containsReturn(node: TsNode): boolean {
  if (isFunctionLike(node)) return false;

  return isReturnStatement(node) || node.forEachChild(containsReturn) === true;
}

function statements(visitor: ReturnVisitor, nodes: readonly TsNode[]): number {
  let flow: number = Flow.Next;

  for (const node of nodes) {
    if (!(flow & Flow.Next)) break;

    flow = (flow & Flow.Break) | statement(visitor, node);
  }

  return flow;
}

/** Учитываем проход в следующий case и выход из switch, пропускаем вложенные функции. */
function statement(visitor: ReturnVisitor, node: TsNode): number {
  if (isReturnStatement(node)) {
    visitor.visit(node.expression);

    return Flow.Stop;
  }

  if (isBlock(node)) return statements(visitor, node.statements);

  if (isIfStatement(node)) {
    const positive = statement(visitor, node.thenStatement);

    const negative = node.elseStatement
      ? statement(visitor, node.elseStatement)
      : Flow.Next;

    return positive | negative;
  }

  if (isSwitchStatement(node)) {
    let hasDefault = false;
    let exits: number = Flow.Stop;

    for (const clause of node.caseBlock.clauses) {
      hasDefault ||= clause.kind === SyntaxKind.DefaultClause;
      exits = (exits & Flow.Break) | statements(visitor, clause.statements);
    }

    return !hasDefault || exits ? Flow.Next : Flow.Stop;
  }

  if (isBreakStatement(node) && !node.label) return Flow.Break;

  if (node.kind === SyntaxKind.ThrowStatement) return Flow.Stop;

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
      if (containsReturn(node)) visitor.complete = false;
  }

  return Flow.Next;
}

/** Неподдержанный путь делает список неполным, но сохраняет известные возвраты. */
export function visitReturns(
  body: TsNode,
  visit: ReturnVisitor["visit"],
): boolean {
  if (!isBlock(body)) {
    visit(body);

    return true;
  }

  const visitor = { visit, complete: true };

  if (statements(visitor, body.statements) & Flow.Next) visit();

  return visitor.complete;
}
