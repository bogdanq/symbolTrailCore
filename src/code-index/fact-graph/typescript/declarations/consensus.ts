import type { NodeHandle, Symbol } from "../../../ts-runtime/sync.ts";
import type { Fact, FactsMap, LibCard } from "../../model/types.ts";
import type { OriginHit } from "../../resolution/origin.ts";
import type { TscSession } from "../../semantic/session.ts";
import { createSessionMemo } from "../../semantic/memo.ts";
import { classPropertyOwner } from "./class-owner.ts";
import { hitForHandle } from "./handle.ts";
import {
  declarationsForAccess,
  hasMultiplePropertyDeclarations,
} from "./property-symbol.ts";
import {
  targetsForPropertyDeclaration,
  propertyTargetKey,
  mergePropertyTarget,
  type PropertyTarget,
} from "./property-targets.ts";

type PropertyConsensus =
  | {
      hit?: OriginHit;
      lib?: LibCard;
      candidates?: { complete: boolean; targets: PropertyTarget[] };
    }
  | undefined;

type SymbolConsensuses = WeakMap<Symbol, { result: PropertyConsensus }>;

const propertyConsensuses = createSessionMemo(
  () =>
    new WeakMap<
      FactsMap,
      {
        calls: SymbolConsensuses;
        values: SymbolConsensuses;
        writes: SymbolConsensuses;
      }
    >(),
);

function propertyDeclarations(
  session: TscSession,
  symbol: Symbol,
  access: Fact["access"],
) {
  const handles = new Map<string, NodeHandle>();
  const owners = new Set<string | undefined>();
  let complete = true;

  for (const root of session.project.checker.getRootSymbols(symbol)) {
    const declarations = declarationsForAccess(root, access);

    if (declarations.length === 0) {
      complete = false;
      continue;
    }

    for (const handle of declarations) {
      const node = handle.resolve(session.project);

      if (!node) {
        complete = false;
        continue;
      }

      const key = JSON.stringify([
        handle.path,
        node.getStart(node.getSourceFile()),
        node.end,
        node.kind,
      ]);

      handles.set(key, handle);
      owners.add(classPropertyOwner(node, symbol.name));
    }
  }

  return { handles, owners, complete };
}

function computePropertyConsensus(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
  call: boolean,
  access: Fact["access"],
): PropertyConsensus {
  const declarations = propertyDeclarations(
    session,
    symbol,
    access,
  );

  const { handles, owners } = declarations;
  let { complete } = declarations;

  if (handles.size < 2 && complete) return undefined;

  if (complete && owners.size === 1 && !owners.has(undefined)) {
    const binding = hitForHandle(
      session,
      factsMap,
      symbol,
      symbol.valueDeclaration,
    );

    if (binding?.target === "binding") return { hit: binding };
  }

  const targets = new Map<string, PropertyTarget>();

  for (const handle of handles.values()) {
    const candidates = targetsForPropertyDeclaration(
      session,
      factsMap,
      symbol,
      handle,
      call,
    );

    for (const candidate of candidates) {
      if (!candidate) {
        complete = false;
        continue;
      }

      const key = propertyTargetKey(candidate);
      targets.set(key, mergePropertyTarget(targets.get(key), candidate));
    }
  }

  const candidates = [...targets.values()];
  const only = candidates[0];

  if (complete && candidates.length === 1 && only) {
    if (only.kind === "library") return { lib: only.card };

    const { kind: _, ...hit } = only;

    return { hit };
  }

  return { candidates: { complete, targets: candidates } };
}

export function propertyConsensus(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
  call = false,
  access: Fact["access"] = "read",
): PropertyConsensus {
  if (!hasMultiplePropertyDeclarations(session, symbol)) return undefined;

  const facts = propertyConsensuses(session);
  let scope = facts.get(factsMap);

  if (!scope) {
    scope = {
      calls: new WeakMap(),
      values: new WeakMap(),
      writes: new WeakMap(),
    };

    facts.set(factsMap, scope);
  }

  const symbols =
    access === "write" ? scope.writes : call ? scope.calls : scope.values;

  const cached = symbols.get(symbol);

  if (cached) return cached.result;

  const result = computePropertyConsensus(
    session,
    factsMap,
    symbol,
    call,
    access,
  );

  symbols.set(symbol, { result });

  return result;
}
