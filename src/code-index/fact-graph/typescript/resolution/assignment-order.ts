import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import {
  getTokenAtPosition,
  isElementAccessExpression,
  isPropertyAccessExpression,
  SyntaxKind,
} from "../../../ts-runtime/ast.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import type { OriginQuery } from "./queries.ts";
import { readsBeforeAssignment } from "../declarations/assignment-value.ts";

/** Сохранённое старое значение не является функцией из следующей записи свойства. */
export function readsBeforePropertyAssignment(
  session: TscSession,
  file: Node,
  query: OriginQuery,
  raw: Symbol,
): boolean {
  if (
    !query.needsOrigin ||
    query.fact.role !== "ref" ||
    query.fact.access !== "read" ||
    !(raw.flags & SymbolFlags.Assignment)
  )
    return false;

  const source = session.project.program.getSourceFile(file.absPath);

  if (!source) return false;

  const token = getTokenAtPosition(source, query.position);
  const access = token.parent;

  if (
    !access ||
    !(
      (isPropertyAccessExpression(access) && access.name === token) ||
      (isElementAccessExpression(access) && access.argumentExpression === token)
    )
  )
    return false;

  const handle = raw.valueDeclaration;

  if (
    !handle ||
    handle.path !== source.fileName ||
    (handle.kind !== SyntaxKind.PropertyAccessExpression &&
      handle.kind !== SyntaxKind.ElementAccessExpression &&
      handle.kind !== SyntaxKind.BinaryExpression)
  )
    return false;

  const declaration = handle.resolve(session.project);

  return Boolean(declaration && readsBeforeAssignment(access, declaration));
}
