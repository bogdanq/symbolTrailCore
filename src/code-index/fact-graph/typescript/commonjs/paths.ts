import {
  isBinaryExpression,
  isElementAccessExpression,
  isIdentifier,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isSourceFile,
  isStringLiteral,
  isVariableDeclaration,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import type { TscSession } from "../../semantic/session.ts";
import { unwrittenSymbol } from "../symbols/writes.ts";
import { CommonJsBase, type CommonJsPath, type FileAnalysis } from "./model.ts";

/** Локальные параметры, переменные и ESM-импорты с теми же именами не являются CJS. */
function builtinRoot(session: TscSession, node: TsNode): boolean {
  const symbol = session.project.checker.getSymbolAtLocation(node);

  const declaration = (
    symbol?.valueDeclaration ?? symbol?.declarations[0]
  )?.resolve(session.project);

  return Boolean(
    declaration &&
    (isSourceFile(declaration) ||
      isBinaryExpression(declaration) ||
      isPropertyAccessExpression(declaration) ||
      isElementAccessExpression(declaration) ||
      (isIdentifier(declaration) &&
        isIdentifier(node) &&
        declaration.text === node.text) ||
      declaration.getSourceFile().isDeclarationFile),
  );
}

function memberPath(
  parent: CommonJsPath | undefined,
  member: string | undefined,
): CommonJsPath | undefined {
  if (!parent || member == null) return undefined;

  if (parent.base === CommonJsBase.ModuleObject) {
    return member === "exports"
      ? { ...parent, base: CommonJsBase.ModuleExports, members: [] }
      : undefined;
  }

  return { ...parent, members: [...parent.members, member] };
}

function identifierPath(
  session: TscSession,
  file: FileAnalysis,
  node: TsNode & { text: string },
): CommonJsPath | undefined {
  if (!file.aliases.has(node.text)) return undefined;

  if (
    (node.text === "module" || node.text === "exports") &&
    builtinRoot(session, node)
  ) {
    return {
      base:
        node.text === "module"
          ? CommonJsBase.ModuleObject
          : CommonJsBase.Exports,
      members: [],
    };
  }

  const symbol = session.project.checker.getSymbolAtLocation(node);
  const declaration = symbol?.valueDeclaration?.resolve(session.project);

  if (!symbol || !declaration || !isVariableDeclaration(declaration))
    return undefined;

  const initializer = declaration.initializer;

  const original =
    initializer &&
    commonJsPath(
      session,
      file,
      initializer,
    );

  return original
    ? {
        ...original,
        unstable: original.unstable || !unwrittenSymbol(session, symbol),
      }
    : undefined;
}

/** Путь и проверки alias кэшируются по узлам одного неизменяемого Program. */
export function commonJsPath(
  session: TscSession,
  file: FileAnalysis,
  node: TsNode,
): CommonJsPath | undefined {
  if (file.paths.has(node)) return file.paths.get(node);

  file.paths.set(node, undefined);
  let path: CommonJsPath | undefined;

  if (isParenthesizedExpression(node)) {
    path = commonJsPath(
      session,
      file,
      node.expression,
    );
  }

  else if (isPropertyAccessExpression(node)) {
    path = memberPath(
      commonJsPath(
        session,
        file,
        node.expression,
      ),
      node.name.text,
    );
  }

  else if (isElementAccessExpression(node)) {
    path = memberPath(
      commonJsPath(
        session,
        file,
        node.expression,
      ),
      isStringLiteral(node.argumentExpression)
        ? node.argumentExpression.text
        : undefined,
    );
  }

  else if (isIdentifier(node)) {
    path = identifierPath(
      session,
      file,
      node,
    );
  }

  file.paths.set(node, path);

  return path;
}
