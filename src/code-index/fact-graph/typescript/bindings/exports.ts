import {
  getTokenAtPosition,
  isExportSpecifier,
} from "../../../ts-runtime/ast.ts";
import type { Fact } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscSession } from "../../semantic/session.ts";

/** Имя после as обозначает экспорт, а не одноимённый локальный импорт. */
export function exportedLocalPosition(
  session: TscSession,
  file: Node,
  fact: Fact,
): number | undefined {
  if (
    fact.role !== "ref" ||
    fact.object ||
    fact.inFunction ||
    fact.name_start == null ||
    !file.exports[fact.name]
  )
    return undefined;

  const source = session.project.program.getSourceFile(file.absPath);

  if (!source) return undefined;

  const token = getTokenAtPosition(source, fact.name_start);
  const specifier = token.parent;

  if (
    !specifier ||
    !isExportSpecifier(specifier) ||
    specifier.name !== token ||
    !specifier.propertyName
  )
    return undefined;

  return specifier.propertyName.getStart(source);
}
