/** Цепочка this.x.y требует AST-доказательства: object также сворачивает результаты вызовов. */
import {
  getTokenAtPosition,
  isPropertyAccessExpression,
  SyntaxKind,
  type Node as TsNode,
} from "../../../ts-runtime/ast.ts";
import type { Fact } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscSession } from "../../semantic/session.ts";
import type { LocalFactIndexes } from "../../resolution/fact-index.ts";
import { stampThisMember } from "../../local/class-members.ts";
import { unwrap } from "../symbols/aliases.ts";

function propertyPath(node: TsNode): string[] | undefined {
  const path: string[] = [];
  let value = unwrap(node);

  while (isPropertyAccessExpression(value)) {
    path.push(value.name.text);
    value = unwrap(value.expression);
  }

  return value.kind === SyntaxKind.ThisKeyword ? path.reverse() : undefined;
}

export function stampThisPath(
  session: TscSession,
  file: Node,
  facts: ReturnType<LocalFactIndexes["of"]>,
  fact: Fact,
  position: number,
): boolean {
  if (!fact.object?.startsWith("this.")) return false;

  const source = session.project.program.getSourceFile(file.absPath);

  if (!source) return false;

  const token = getTokenAtPosition(source, position);
  const access = token.parent;

  if (!access || !isPropertyAccessExpression(access)) return false;

  const path = propertyPath(access.expression);

  if (!path?.length) return false;

  const stamped = stampThisMember(
    file.id,
    facts,
    fact,
    path,
  );

  if (stamped && fact.originResolution)
    fact.originResolution.source = "typescript";

  return stamped;
}
