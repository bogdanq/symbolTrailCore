/** SCIP уточняет незаполненные цели; сигнатуры вызовов остаются отдельным fallback. */
import type { Fact, FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import type { TscSession } from "../semantic/session.ts";
import { stampCallSignatures } from "../typescript/signatures/stamp.ts";
import { indexRootOf } from "../resolution/paths.ts";
import { loadScipFile, type ScipJson } from "./input.ts";
import { collectScipTargets } from "./targets.ts";
import { collectScipUses } from "./occurrences.ts";
import { applyScipUses } from "./apply.ts";

const scipBySession = new WeakMap<TscSession, ScipJson | undefined>();

export function stampOriginScip(
  session: TscSession,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  ids?: ReadonlySet<string>,
  anyReceivers?: ReadonlySet<Fact>,
) {
  if (!scipBySession.has(session)) {
    const root = indexRootOf(fileMap);
    scipBySession.set(session, root ? loadScipFile(root) : undefined);
  }

  const json = scipBySession.get(session);

  if (json) {
    const definitions = collectScipTargets(
      json,
      fileMap,
      factsMap,
      session,
    );

    const uses = collectScipUses(
      json,
      fileMap,
      definitions,
      session,
      ids,
    );

    applyScipUses(
      factsMap,
      uses,
      ids,
    );
  }

  stampCallSignatures(
    session,
    fileMap,
    factsMap,
    ids,
    anyReceivers,
  );
}
