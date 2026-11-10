import {
  getTokenAtPosition,
  isElementAccessExpression,
  isPropertyAccessExpression,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import type { Fact } from "../../model/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import type { FileAnalysis } from "./model.ts";
import { analysisOf } from "./analysis.ts";
import { commonJsPath } from "./paths.ts";
import { commonJsPathAllowed } from "./policy.ts";

/** Сам identifier получателя не наследует символ всего export-assignment. */
function expressionAt(file: FileAnalysis, position: number): TsNode {
  const token = getTokenAtPosition(file.source, position);
  const parent = token.parent;

  if (
    (isPropertyAccessExpression(parent) && parent.name === token) ||
    (isElementAccessExpression(parent) && parent.argumentExpression === token)
  )
    return parent;

  return token;
}

export function commonJsOriginAllowed(
  session: TscSession,
  absolutePath: string,
  fact: Fact,
  position: number,
): boolean {
  if (fact.role !== "call" && fact.role !== "ref") return true;

  const file = analysisOf(session, absolutePath);

  if (!file) return true;

  const expression = expressionAt(file, position);

  const path = commonJsPath(
    session,
    file,
    expression,
  );

  return (
    !path ||
    commonJsPathAllowed(
      path,
      file.writes,
      fact.access === "write",
    )
  );
}
