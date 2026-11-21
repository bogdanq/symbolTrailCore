import {
  isBinaryExpression,
  isIdentifier,
  isVariableDeclaration,
  SyntaxKind,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import type { TscSession } from "../../semantic/session.ts";
import { createSessionMemo } from "../../semantic/memo.ts";
import { pathKey, type FileAnalysis } from "./model.ts";
import { commonJsPath } from "./paths.ts";

const filesForSession = createSessionMemo(
  () => new Map<string, FileAnalysis | undefined>(),
);

export function analysisOf(
  session: TscSession,
  absolutePath: string,
): FileAnalysis | undefined {
  const files = filesForSession(session);

  if (files.has(absolutePath)) return files.get(absolutePath);

  const source = session.project.program.getSourceFile(absolutePath);

  if (!source || !/\b(?:module|exports)\b/.test(source.text)) {
    files.set(absolutePath, undefined);

    return undefined;
  }

  const file: FileAnalysis = {
    source,
    paths: new WeakMap(),
    aliases: new Set(["module", "exports"]),
    writes: new Set(),
  };

  const visit = (node: TsNode): void => {
    if (
      isVariableDeclaration(node) &&
      isIdentifier(node.name) &&
      node.initializer &&
      commonJsPath(
        session,
        file,
        node.initializer,
      )
    )
      file.aliases.add(node.name.text);

    if (
      isBinaryExpression(node) &&
      node.operatorToken.kind >= SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= SyntaxKind.LastAssignment
    ) {
      const path = commonJsPath(
        session,
        file,
        node.left,
      );

      if (path) {
        const key = pathKey(path);
        file.writes.add(key);
      }
    }

    node.forEachChild(visit);
  };

  visit(source);
  files.set(absolutePath, file);

  return file;
}
