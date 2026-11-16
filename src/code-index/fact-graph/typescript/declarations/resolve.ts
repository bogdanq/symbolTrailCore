import type { Symbol } from "../../../ts-runtime/sync.ts";
import type { Fact, FactsMap } from "../../model/types.ts";
import type { OriginHit } from "../../resolution/origin.ts";
import type { TscSession } from "../../semantic/session.ts";
import { propertyConsensus } from "./consensus.ts";
import { hitForHandle } from "./handle.ts";
import { stampHit } from "../../resolution/origin.ts";
import { takeLib } from "../../libraries/cards.ts";
import { resetResolvedTarget } from "../../resolution/target-candidates.ts";

/** Несколько разных точных целей нельзя подменять первой декларацией чекера. */
export function isAmbiguousPropertySymbol(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
): boolean {
  const consensus = propertyConsensus(
    session,
    factsMap,
    symbol,
  );

  return Boolean(consensus?.candidates);
}

/** Применяет известное множество отдельно от точного происхождения. */
export function stampPropertyConsensus(
  session: TscSession,
  factsMap: FactsMap,
  fact: Fact,
  fileId: string,
  symbol: Symbol,
  reason: "union" | "intersection" = "union",
): boolean {
  const consensus = propertyConsensus(
    session,
    factsMap,
    symbol,
    fact.role === "call",
    fact.access,
  );

  if (!consensus) return false;

  resetResolvedTarget(fact);

  if (consensus.hit) {
    stampHit(
      fact,
      consensus.hit,
      fileId,
      "typescript",
    );
  }

  else if (consensus.lib) {
    fact.lib = takeLib(factsMap, consensus.lib);
  }

  else if (consensus.candidates) {
    fact.targetCandidates = {
      reason,
      complete: consensus.candidates.complete,
      targets: consensus.candidates.targets.map((target) =>
        target.kind === "library"
          ? { kind: "library", lib: takeLib(factsMap, target.card) }
          : { ...target },
      ),
    };
  }

  return true;
}

export function hitFromSymbol(
  session: TscSession,
  factsMap: FactsMap,
  symbol: Symbol,
): OriginHit | undefined {
  const consensus = propertyConsensus(
    session,
    factsMap,
    symbol,
  );

  if (consensus) return consensus.hit;

  return hitForHandle(
    session,
    factsMap,
    symbol,
    symbol.valueDeclaration ?? symbol.declarations[0],
  );
}
