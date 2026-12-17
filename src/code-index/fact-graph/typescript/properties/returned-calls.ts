/** Вызовы полей фабрики и чтения значений после деструктуризации. */
import {
  isCallExpression,
  isIdentifier,
  SyntaxKind,
} from "../../../ts-runtime/ast.ts";
import type { Symbol } from "../../../ts-runtime/sync.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { FactRole } from "../../model/types.ts";
import { createSessionMemo } from "../../semantic/memo.ts";
import { stampHit } from "../../resolution/origin.ts";
import { stampTargetCandidates } from "../../resolution/target-candidates.ts";
import type { FollowedTargetContext } from "../resolution/followed-target.ts";
import type { OriginQuery } from "../resolution/queries.ts";
import { callAtPosition } from "../session/queries.ts";
import { unwrap } from "../symbols/aliases.ts";
import { destructuredField, returnedField } from "./returned-fields.ts";
import { memberSource } from "./returned/sources.ts";
import { collectTargets, type ReturnedTargets } from "./returned/targets.ts";

const Role = {
  Call: "call",
  Reference: "ref",
} as const satisfies Record<string, FactRole>;

const bindings = createSessionMemo(
  () => new Map<number, ReturnedTargets | undefined>(),
);

function bindingTargets(context: FollowedTargetContext, raw: Symbol) {
  const cache = bindings(context.session);

  if (!cache.has(raw.id)) {
    const targets = collectTargets(
      context,
      destructuredField(context, raw),
      raw,
      true,
    );

    cache.set(raw.id, targets);
  }

  return cache.get(raw.id);
}

function matchingCallee(
  context: FollowedTargetContext,
  file: Node,
  query: OriginQuery,
) {
  const { fact, position } = query;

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

  return unwrap(call.expression);
}

function returnedTargets(
  context: FollowedTargetContext,
  file: Node,
  query: OriginQuery,
  raw: Symbol | undefined,
): ReturnedTargets | undefined {
  const { fact } = query;

  // Типовые контракты разрешаются обычным путём.
  const kind = (raw?.valueDeclaration ?? raw?.declarations[0])?.kind;

  if (!fact.object) {
    if (!raw || raw.declarations.length !== 1) return undefined;

    if (fact.role === Role.Reference)
      return kind === SyntaxKind.BindingElement
        ? bindingTargets(context, raw)
        : undefined;

    if (
      kind !== SyntaxKind.BindingElement &&
      kind !== SyntaxKind.VariableDeclaration
    )
      return undefined;
  }

  else if (
    kind != null &&
    kind !== SyntaxKind.PropertyAssignment &&
    kind !== SyntaxKind.ShorthandPropertyAssignment &&
    kind !== SyntaxKind.MethodDeclaration
  )
    return undefined;

  const access = matchingCallee(
    context,
    file,
    query,
  );

  if (!access) return undefined;

  if (!fact.object && raw && isIdentifier(access))
    return bindingTargets(context, raw);

  const member = memberSource(access);

  if (!member) return undefined;

  const field = returnedField(
    context,
    member.receiver,
    member.name,
  );

  return collectTargets(
    context,
    field,
    raw,
    !fact.object,
  );
}

export function stampReturnedValue(
  context: FollowedTargetContext,
  file: Node,
  query: OriginQuery,
  raw: Symbol | undefined,
): boolean {
  const { fact } = query;

  if (!query.needsOrigin || fact.isNew) return false;

  const bareRead =
    fact.role === Role.Reference &&
    fact.access === "read" &&
    !fact.object &&
    query.position === query.symbolPosition;

  if (fact.role !== Role.Call && !bareRead) return false;

  const resolved = returnedTargets(
    context,
    file,
    query,
    raw,
  );

  if (!resolved || (bareRead && !resolved.callable)) return false;

  if (query.localRead && fact.origin?.symbol)
    fact.binding = { file: file.id, symbol: fact.origin.symbol };

  if ("hit" in resolved) {
    stampHit(
      fact,
      resolved.hit,
      file.id,
      "typescript",
    );
  }

  else stampTargetCandidates(fact, resolved.candidates);

  return true;
}
