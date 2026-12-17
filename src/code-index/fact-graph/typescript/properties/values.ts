/** Значение initializer свойства с учётом перезаписанных alias. */
import {
  isIdentifier,
  isPropertyAssignment,
  isPropertyDeclaration,
  isPropertyAccessExpression,
  isObjectLiteralExpression,
  isSpreadAssignment,
  isComputedPropertyName,
  isShorthandPropertyAssignment,
  isVariableDeclaration,
  SyntaxKind,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import {
  SymbolFlags,
  type Project,
  type Symbol,
} from "../../../ts-runtime/sync.ts";
import type { TscSession } from "../../semantic/session.ts";
import { unwrap } from "../symbols/aliases.ts";
import { unwrittenSymbol } from "../symbols/writes.ts";
import { hasMultiplePropertyDeclarations } from "../declarations/property-symbol.ts";
import { assignmentValue } from "../declarations/assignment-value.ts";

/** Каждый переход проверяет записи; тип получателя не заменяет его значение. */
function followUnwrittenSymbol(
  session: TscSession,
  start: Symbol,
  canFollow?: (symbol: Symbol) => boolean,
): Symbol | undefined {
  const { project } = session;
  const checker = project.checker;
  const seen = new Set<number>();
  let current = start;

  while (true) {
    if (!unwrittenSymbol(session, current) || seen.has(current.id))
      return undefined;

    if (canFollow && !canFollow(current)) return undefined;

    seen.add(current.id);

    if (current.flags & SymbolFlags.Alias) {
      const next = checker.getAliasedSymbol(current);

      if (checker.isUnknownSymbol(next)) return undefined;

      current = next;
      continue;
    }

    const handle = current.valueDeclaration ?? current.declarations[0];

    if (
      current.flags & SymbolFlags.Variable &&
      handle?.kind === SyntaxKind.VariableDeclaration
    ) {
      const declaration = handle.resolve(project);

      const initializer =
        declaration &&
        isVariableDeclaration(declaration) &&
        declaration.initializer;

      const value = initializer ? unwrap(initializer) : undefined;

      if (value && isIdentifier(value)) {
        const next = checker.getSymbolAtLocation(value);

        if (!next || checker.isUnknownSymbol(next)) return undefined;

        current = next;
        continue;
      }
    }

    return current;
  }
}

/** Тип переменной сам по себе не доказывает, какой объект хранится в получателе. */
function stableReceiver(project: Project, symbol: Symbol): boolean {
  if (symbol.flags & SymbolFlags.Alias) return true;

  if (
    symbol.flags & SymbolFlags.Module &&
    !(symbol.flags & (SymbolFlags.Class | SymbolFlags.Function))
  )
    return true;

  const handle = symbol.valueDeclaration ?? symbol.declarations[0];
  const declaration = handle?.resolve(project);

  if (
    !declaration ||
    !(
      isVariableDeclaration(declaration) ||
      isPropertyAssignment(declaration) ||
      isPropertyDeclaration(declaration)
    ) ||
    ("type" in declaration && declaration.type) ||
    !declaration.initializer
  )
    return false;

  const initializer = unwrap(declaration.initializer);

  if (isObjectLiteralExpression(initializer)) {
    return initializer.properties.every(
      (property) =>
        !isSpreadAssignment(property) &&
        !(
          "name" in property &&
          property.name &&
          isComputedPropertyName(property.name)
        ),
    );
  }

  return isVariableDeclaration(declaration) && isIdentifier(initializer);
}

/** Статическая цепочка допустима, пока не перезаписаны её цель и получатели. */
export function unwrittenValue(
  session: TscSession,
  initializer: TsNode,
): Symbol | undefined {
  const { project } = session;
  const checker = project.checker;
  let node = unwrap(initializer);
  let target: Symbol | undefined;
  let contract = false;

  const canFollowReceiver = (symbol: Symbol) => stableReceiver(project, symbol);

  while (isIdentifier(node) || isPropertyAccessExpression(node)) {
    if (isPropertyAccessExpression(node) && node.questionDotToken)
      return undefined;

    const raw = checker.getSymbolAtLocation(node);

    if (
      !raw ||
      checker.isUnknownSymbol(raw) ||
      raw.flags & SymbolFlags.Accessor
    )
      return undefined;

    const value = followUnwrittenSymbol(
      session,
      raw,
      target && !contract ? canFollowReceiver : undefined,
    );

    if (
      !value ||
      checker.isUnknownSymbol(value) ||
      value.flags & SymbolFlags.Accessor
    )
      return undefined;

    if (!target) {
      target = value;
      const kind = (value.valueDeclaration ?? value.declarations[0])?.kind;

      contract =
        kind === SyntaxKind.PropertySignature ||
        kind === SyntaxKind.MethodSignature;
    }

    if (isIdentifier(node)) return target;

    node = unwrap(node.expression);
  }

  return undefined;
}

/** `{ foo }` и `o.x`: символ свойства → значение сокращения или decl поля. Не find-refs. */
export function propertyOrigin(
  session: TscSession,
  symbol: Symbol,
): Symbol | undefined {
  if (hasMultiplePropertyDeclarations(session, symbol)) return undefined;

  const { project } = session;
  const checker = project.checker;
  const handle = symbol.valueDeclaration ?? symbol.declarations[0];

  if (
    !handle ||
    (handle.kind !== SyntaxKind.PropertyAssignment &&
      handle.kind !== SyntaxKind.ShorthandPropertyAssignment &&
      handle.kind !== SyntaxKind.PropertyDeclaration &&
      handle.kind !== SyntaxKind.BinaryExpression &&
      handle.kind !== SyntaxKind.PropertyAccessExpression &&
      handle.kind !== SyntaxKind.ElementAccessExpression)
  )
    return undefined;

  const node = handle?.resolve(project);

  if (!node) return undefined;

  const shorthand = isShorthandPropertyAssignment(node)
    ? checker.getShorthandAssignmentValueSymbol(node)
    : undefined;

  if (shorthand && !checker.isUnknownSymbol(shorthand)) {
    return followUnwrittenSymbol(session, shorthand);
  }

  const initializer =
    isPropertyAssignment(node) || isPropertyDeclaration(node)
      ? node.initializer
      : assignmentValue(node);

  if (!initializer) return undefined;

  return unwrittenValue(session, initializer);
}
