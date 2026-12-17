/** Ссылка на внешнее значение в сокращённой записи свойства объекта. */
import {
  getTokenAtPosition,
  isShorthandPropertyAssignment,
  SyntaxKind,
} from "../../../ts-runtime/ast.ts";
import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { Fact } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";

/** Ссылку на локальное имя отличаем от обращения к свойству объекта. */
export function shorthandReferenceSymbol(
  session: TscSession,
  absolutePath: string,
  position: number,
  fact: Fact,
  raw: Symbol,
): Symbol | undefined {
  if (fact.role !== "ref" || fact.object) return raw;

  return shorthandValueSymbol(
    session,
    absolutePath,
    position,
    raw,
  );
}

/** В { x } и ({ x } = value) одно имя обозначает ключ и локальную переменную. */
export function shorthandValueSymbol(
  session: TscSession,
  absolutePath: string,
  position: number,
  raw: Symbol,
): Symbol | undefined {
  if (!(raw.flags & SymbolFlags.Property)) return raw;

  const handle = raw.valueDeclaration ?? raw.declarations[0];

  if (handle?.kind !== SyntaxKind.ShorthandPropertyAssignment) return raw;

  const source = session.project.program.getSourceFile(absolutePath);

  if (!source) return undefined;

  const node = getTokenAtPosition(source, position).parent;

  if (
    !node ||
    !isShorthandPropertyAssignment(node) ||
    node.name.getStart(source) !== position
  )
    return raw;

  const value = session.project.checker.getShorthandAssignmentValueSymbol(node);

  return value && !session.project.checker.isUnknownSymbol(value)
    ? value
    : undefined;
}
