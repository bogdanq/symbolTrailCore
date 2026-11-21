import type { Symbol } from "../../../ts-runtime/sync.ts";
import {
  isImportClause,
  isImportSpecifier,
  SyntaxKind,
} from "../../../ts-runtime/ast.ts";
import type { TscSession } from "../../semantic/session.ts";

/** Фабрика должна ссылаться на value-import, а не затенённую переменную или тип. */
export function isValueImport(
  session: TscSession,
  symbol: Symbol | undefined,
): boolean {
  const handle = symbol?.declarations[0];
  const kind = handle?.kind;

  if (
    kind !== SyntaxKind.ImportSpecifier &&
    kind !== SyntaxKind.ImportClause &&
    kind !== SyntaxKind.NamespaceImport
  )
    return false;

  const declaration = handle?.resolve(session.project);

  if (
    !declaration ||
    (isImportSpecifier(declaration) && declaration.isTypeOnly)
  )
    return false;

  let clause = declaration;

  while (clause.parent && !isImportClause(clause)) clause = clause.parent;

  return (
    isImportClause(clause) && clause.phaseModifier !== SyntaxKind.TypeKeyword
  );
}
