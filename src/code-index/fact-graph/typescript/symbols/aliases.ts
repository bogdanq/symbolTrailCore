/** Разрешение импортных и локальных alias с защитой от циклов и кэшем переходов. */
import type { Node as TsNode } from "../../../ts-runtime/ast.ts";
import {
  isCallExpression,
  isExportDeclaration,
  isExternalModuleReference,
  isIdentifier,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isParenthesizedExpression,
  isVariableDeclaration,
  isStringLiteral,
} from "../../../ts-runtime/ast.ts";
import {
  SymbolFlags,
  type Checker,
  type Project,
  type Symbol,
} from "../../../ts-runtime/sync.ts";
import type { TscSession } from "../../semantic/session.ts";
import { unwrittenSymbol } from "./writes.ts";

export type AliasHit = { symbol: Symbol };

export function unwrap(node: TsNode): TsNode {
  let cur = node;

  while (isParenthesizedExpression(cur)) cur = cur.expression;

  return cur;
}

/** Модуль берётся у точного specifier компилятора, без повторного разбора провайдера. */
function importedModule(
  checker: Checker,
  project: Project,
  symbol: Symbol,
): Symbol | undefined {
  const declaration = (
    symbol.valueDeclaration ?? symbol.declarations[0]
  )?.resolve(project);

  if (!declaration) return undefined;

  if (
    isVariableDeclaration(declaration) &&
    declaration.initializer &&
    isCallExpression(declaration.initializer)
  ) {
    const argument = declaration.initializer.arguments[0];

    return argument && isStringLiteral(argument)
      ? checker.getSymbolAtLocation(argument)
      : undefined;
  }

  if (
    isImportEqualsDeclaration(declaration) &&
    isExternalModuleReference(declaration.moduleReference) &&
    declaration.moduleReference.expression
  )
    return checker.getSymbolAtLocation(declaration.moduleReference.expression);

  for (
    let owner: TsNode | undefined = declaration;
    owner;
    owner = owner.parent
  ) {
    if (isImportDeclaration(owner) || isExportDeclaration(owner))
      return owner.moduleSpecifier
        ? checker.getSymbolAtLocation(owner.moduleSpecifier)
        : undefined;
  }

  return undefined;
}

/** Импорт сохраняет binding провайдера и не раскрывает initializer переменной. */
export function aliasedSymbol(session: TscSession, symbol: Symbol): Symbol {
  if (!(symbol.flags & SymbolFlags.Alias)) return symbol;

  // Составное присваивание проверяет consensus, а не последняя alias-цель TS.
  if (symbol.flags & SymbolFlags.Assignment && symbol.declarations.length > 1)
    return symbol;

  const { project } = session;
  const checker = project.checker;

  const exported = importedModule(
    checker,
    project,
    symbol,
  )?.getExport("export=");

  if (
    exported &&
    exported.flags & SymbolFlags.Assignment &&
    exported.declarations.length > 1
  )
    return exported;

  const aliased = checker.getAliasedSymbol(symbol);

  return checker.isUnknownSymbol(aliased) ? symbol : aliased;
}

function aliasStep(session: TscSession, cur: Symbol): Symbol | undefined {
  const { project } = session;
  const checker = project.checker;
  const aliased = aliasedSymbol(session, cur);

  if (aliased.id !== cur.id) return aliased;

  if (cur.flags & SymbolFlags.Variable) {
    const handle = cur.valueDeclaration ?? cur.declarations[0];

    // Глобальные переменные стандартной .d.ts-библиотеки не имеют initializer-alias.
    if (
      handle?.path.endsWith(".d.ts") &&
      project.program.getSourceFileMetadataByPath(handle.path)?.isDefaultLibrary
    ) {
      return undefined;
    }

    if (!unwrittenSymbol(session, cur)) return undefined;

    const decl = handle?.resolve(project);

    if (decl && isVariableDeclaration(decl) && decl.initializer) {
      const init = unwrap(decl.initializer);

      if (isIdentifier(init)) {
        const next = checker.getSymbolAtLocation(init);

        if (next && next.id !== cur.id) return next;
      }
    }
  }

  return undefined;
}

export function followSymbol(
  session: TscSession,
  start: Symbol,
  memo: Map<number, AliasHit>,
): Symbol {
  const path: Symbol[] = [];
  const seen = new Set<number>();
  let cur = start;

  while (true) {
    const hit = memo.get(cur.id);

    if (hit) {
      cur = hit.symbol;
      break;
    }

    if (seen.has(cur.id)) {
      for (const step of path) memo.set(step.id, { symbol: step });

      return start;
    }

    seen.add(cur.id);
    path.push(cur);

    const next = aliasStep(session, cur);

    if (!next) break;

    cur = next;
  }

  for (const step of path) memo.set(step.id, { symbol: cur });

  return cur;
}
