/** Разрешаем только вызовы полей, для которых можно установить фабрику. */
import {
  isCallExpression,
  isElementAccessExpression,
  isIdentifier,
  isPropertyAccessExpression,
  SyntaxKind,
} from "../../../ts-runtime/ast.ts";
import { SymbolFlags, type Symbol } from "../../../ts-runtime/sync.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { Fact } from "../../model/types.ts";
import { stampHit } from "../../resolution/origin.ts";
import {
  indexedTargetKey,
  stampTargetCandidates,
  type IndexedTarget,
} from "../../resolution/target-candidates.ts";
import type { FollowedTargetContext } from "../resolution/followed-target.ts";
import type { OriginQuery } from "../resolution/queries.ts";
import { callAtPosition } from "../session/queries.ts";
import { unwrap } from "../symbols/aliases.ts";
import { interpretSymbol } from "../symbols/resolve.ts";
import { unwrittenSymbol } from "../symbols/writes.ts";
import { staticPropertyName } from "./context.ts";
import {
  destructuredField,
  returnedField,
  type ReturnedField,
} from "./returned-fields.ts";

function calledField(
  context: FollowedTargetContext,
  file: Node,
  query: OriginQuery,
  raw: Symbol | undefined,
): ReturnedField | undefined {
  const { fact, position } = query;

  // Типовые контракты разрешаются обычным путём.
  const kind = (raw?.valueDeclaration ?? raw?.declarations[0])?.kind;

  if (!fact.object) {
    if (kind !== SyntaxKind.BindingElement || raw?.declarations.length !== 1)
      return undefined;
  }

  else if (
    kind != null &&
    kind !== SyntaxKind.PropertyAssignment &&
    kind !== SyntaxKind.ShorthandPropertyAssignment &&
    kind !== SyntaxKind.MethodDeclaration
  )
    return undefined;

  const call = callAtPosition(
    context.session,
    file.absPath,
    position,
  );

  if (
    !call ||
    !isCallExpression(call) ||
    call.getStart() !== fact.call_start ||
    call.end !== fact.call_end
  )
    return undefined;

  const access = unwrap(call.expression);

  if (!fact.object && raw && isIdentifier(access))
    return destructuredField(context, raw);

  if (!isPropertyAccessExpression(access) && !isElementAccessExpression(access))
    return undefined;

  const name = isElementAccessExpression(access)
    ? staticPropertyName(access.argumentExpression, true)
    : access.name.text;

  if (name == null) return undefined;

  return returnedField(
    context,
    access.expression,
    name,
  );
}

function collectTargets(
  context: FollowedTargetContext,
  field: ReturnedField,
  fact: Fact,
) {
  const { session, factsMap, aliases } = context;
  const targets = new Map<string, IndexedTarget>();
  let complete = field.complete;

  for (const site of field.sites) {
    const symbol = session.project.checker.getSymbolAtLocation(site.name);

    // Геттер вызывается при чтении поля, а здесь вызывают извлечённое значение.
    if (!symbol || symbol.flags & SymbolFlags.Accessor) {
      complete = false;
      continue;
    }

    if (!fact.object && !unwrittenSymbol(session, symbol)) return undefined;

    const hit = interpretSymbol(
      session,
      factsMap,
      symbol,
      aliases,
      true,
    )?.hit;

    if (hit?.target !== "declaration") {
      complete = false;
      continue;
    }

    const target: IndexedTarget = {
      ...hit,
      target: hit.target,
      kind: "indexed",
    };

    targets.set(indexedTargetKey(target), target);
  }

  return { targets: [...targets.values()], complete };
}

export function stampReturnedCall(
  context: FollowedTargetContext,
  file: Node,
  query: OriginQuery,
  raw: Symbol | undefined,
): boolean {
  const { fact } = query;

  if (!query.needsOrigin || fact.role !== "call" || fact.isNew) return false;

  const field = calledField(
    context,
    file,
    query,
    raw,
  );

  if (!field || (raw && !unwrittenSymbol(context.session, raw))) return false;

  const resolved = collectTargets(
    context,
    field,
    fact,
  );

  if (!resolved) return false;

  const { targets, complete } = resolved;
  const [first] = targets;

  if (!first) return false;

  if (complete && !field.mayBeAbsent && targets.length === 1) {
    const { kind: _, ...hit } = first;

    stampHit(
      fact,
      hit,
      file.id,
      "typescript",
    );
  }

  else {
    stampTargetCandidates(fact, { reason: "union", complete, targets });
  }

  return true;
}
