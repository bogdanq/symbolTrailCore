import type { Symbol } from "../../../../ts-runtime/sync.ts";
import type { DeclKind, Fact } from "../../../model/types.ts";
import type { OriginHit } from "../../../resolution/origin.ts";
import {
  indexedTargetKey,
  type IndexedTarget,
} from "../../../resolution/target-candidates.ts";
import type { FollowedTargetContext } from "../../resolution/followed-target.ts";
import { interpretSymbol } from "../../symbols/resolve.ts";
import { unwrittenSymbol } from "../../symbols/writes.ts";
import type { ReturnedField } from "./selection.ts";

const callableKinds = new Set<DeclKind>(["function", "method"]);

const indexedDeclaration = {
  kind: "indexed",
  target: "declaration",
} as const satisfies Pick<IndexedTarget, "kind" | "target">;

export type ReturnedTargets =
  | { callable: boolean; hit: OriginHit }
  | { callable: boolean; candidates: NonNullable<Fact["targetCandidates"]> };

function isFunctionTarget(context: FollowedTargetContext, hit: OriginHit) {
  const { session, factsMap, indexes } = context;
  const files = hit.repo ? session.world?.facts[hit.repo] : factsMap;
  const facts = files?.[hit.file]?.facts;
  const kind = facts && indexes.of(facts).bySymbol.get(hit.symbol)?.declKind;

  return kind != null && callableKinds.has(kind);
}

export function collectTargets(
  context: FollowedTargetContext,
  field: ReturnedField | undefined,
  raw: Symbol | undefined,
  checkCallable: boolean,
): ReturnedTargets | undefined {
  if (!field || (raw && !unwrittenSymbol(context.session, raw)))
    return undefined;

  const { session, factsMap, aliases } = context;
  const targets = new Map<string, IndexedTarget>();
  let complete = field.complete;
  let callable = true;

  for (const { symbol } of field.sites) {
    const hit = interpretSymbol(
      session,
      factsMap,
      symbol,
      aliases,
      true,
    )?.hit;

    if (hit?.target !== indexedDeclaration.target) {
      complete = false;
      continue;
    }

    if (checkCallable && callable) callable = isFunctionTarget(context, hit);

    const target = { ...hit, ...indexedDeclaration };

    targets.set(indexedTargetKey(target), target);
  }

  const values = [...targets.values()];
  const [first] = values;

  if (!first) return undefined;

  if (complete && !field.mayBeAbsent && values.length === 1) {
    const { kind: _, ...hit } = first;

    return { callable, hit };
  }

  return {
    callable,
    candidates: { reason: "union", complete, targets: values },
  };
}
