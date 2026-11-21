/** Сопоставление TS-деклараций с фактами без смешения контрактов и реализаций. */
import {
  getTokenAtPosition,
  isIdentifier,
  isTypeNode,
  SyntaxKind,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import { declarationCandidates } from "../session/queries.ts";
import type { originFileOfAbs, TscSession } from "../../semantic/session.ts";
import {
  declAtPosition,
  originTargetOf,
  type OriginHit,
} from "../../resolution/origin.ts";

type DeclarationLocation = {
  start: number;
  end?: number;
  name?: string;
};

/** Модификаторы export/default не входят в span объявления, извлечённого lang. */
function declarationStart(node: TsNode): number {
  const name = (node as TsNode & { name?: TsNode }).name;

  if (name) return name.getStart();

  if (
    node.kind === SyntaxKind.FunctionDeclaration ||
    node.kind === SyntaxKind.ClassDeclaration
  ) {
    const keyword = node
      .getChildren()
      .find(
        (child) =>
          child.kind === SyntaxKind.FunctionKeyword ||
          child.kind === SyntaxKind.ClassKeyword,
      );

    if (keyword) return keyword.getStart();
  }

  return node.getStart();
}

/** Tree-sitter оставляет разделитель поля или члена типа за пределами его span. */
export function declarationEnd(node: TsNode): number {
  if (
    node.kind !== SyntaxKind.MethodSignature &&
    node.kind !== SyntaxKind.PropertySignature &&
    node.kind !== SyntaxKind.PropertyDeclaration
  )
    return node.end;

  const token = getTokenAtPosition(node.getSourceFile(), node.end - 1);

  return token.kind === SyntaxKind.SemicolonToken ||
    token.kind === SyntaxKind.CommaToken
    ? token.pos
    : node.end;
}

export function hitFromDeclaration(
  session: TscSession,
  target: NonNullable<ReturnType<typeof originFileOfAbs>>,
  node: TsNode,
  location: DeclarationLocation,
): OriginHit | undefined {
  const { end, name } = location;
  const start = end == null ? location.start : declarationStart(node);

  const line =
    node.getSourceFile().getLineAndCharacterOfPosition(start).line + 1;

  const declaration = declAtPosition(
    declarationCandidates(
      session,
      target.facts,
      end,
    ),
    start,
    line,
    name,
    end,
  );

  if (!declaration?.symbol) return undefined;

  const astName = (node as TsNode & { name?: TsNode }).name;

  if (
    astName &&
    isIdentifier(astName) &&
    node.kind !== SyntaxKind.FunctionExpression &&
    node.kind !== SyntaxKind.ClassExpression &&
    declaration.name !== astName.text &&
    declaration.name !== astName.getText()
  )
    return undefined;

  if (
    node.kind === SyntaxKind.VariableDeclaration &&
    declaration.declKind !== "variable"
  )
    return undefined;

  if (
    node.kind === SyntaxKind.Parameter &&
    declaration.declKind !== "parameter" &&
    declaration.declKind !== "variable"
  )
    return undefined;

  return {
    file: target.file,
    symbol: declaration.symbol,
    target: originTargetOf(
      declaration,
      node.getSourceFile().isDeclarationFile ||
        node.kind === SyntaxKind.PropertySignature ||
        node.kind === SyntaxKind.MethodSignature ||
        isTypeNode(node),
    ),
    ...("repo" in target ? { repo: target.repo } : {}),
  };
}
