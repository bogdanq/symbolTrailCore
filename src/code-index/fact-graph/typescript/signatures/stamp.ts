/** Разрешение вызовов и перегрузок контрактов по выбранной TypeScript-сигнатуре. */
import type { Fact, FactsMap } from "../../model/types.ts";
import type { Node } from "../../../file-graph/types.ts";
import {
  callAtPosition,
  factPosition,
  standardLibraryCalls,
} from "../session/queries.ts";
import { needsOrigin } from "../../resolution/holes.ts";
import { originFiles } from "../../resolution/paths.ts";
import { stampHit } from "../../resolution/origin.ts";
import type { TscSession } from "../../semantic/session.ts";
import { signatureHit } from "./resolve.ts";
import { commonJsOriginAllowed } from "../commonjs/guard.ts";

function signatureMode(fact: Fact): "missing" | "contract" | undefined {
  if (fact.role !== "call" || fact.lib || fact.targetCandidates)
    return undefined;

  if (
    fact.originResolution?.source === "typescript" &&
    fact.originResolution.target === "contract"
  )
    return "contract";

  return needsOrigin(fact) ? "missing" : undefined;
}

/** Сигнатура закрывает дыры origin и уточняет перегрузку типового контракта. */
export function stampCallSignatures(
  session: TscSession,
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  ids?: ReadonlySet<string>,
  anyReceivers?: ReadonlySet<Fact>,
) {
  for (const file of originFiles(fileMap, ids)) {
    const facts = factsMap[file.id]?.facts;

    if (!facts) continue;

    for (const fact of facts) {
      const mode = signatureMode(fact);

      if (!mode) continue;

      const pos = factPosition(
        session,
        file.id,
        fact,
      );

      if (pos == null) continue;

      if (
        !commonJsOriginAllowed(
          session,
          file.absPath,
          fact,
          pos,
        )
      )
        continue;

      try {
        const call = callAtPosition(
          session,
          file.absPath,
          pos,
        );

        if (!call) continue;

        const exactCall =
          fact.call_start === call.getStart() && fact.call_end === call.end;

        // JSX/new внутри аргумента не должны получать сигнатуру внешнего вызова.
        if (!exactCall || standardLibraryCalls(session).has(call)) continue;

        // Сигнатура any-вызова не доказывает связь с конкретной декларацией.
        if (anyReceivers?.has(fact) && !fact.isNew && exactCall) continue;

        const hit = signatureHit(
          session,
          factsMap,
          call,
          fact.name,
        );

        if (!hit || (mode === "contract" && hit.target !== "contract"))
          continue;

        if (
          mode === "contract" &&
          fact.origin?.file === hit.file &&
          fact.origin.symbol === hit.symbol &&
          fact.origin.repo === hit.repo
        )
          continue;

        stampHit(
          fact,
          hit,
          file.id,
          "signature",
        );
      }

      catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        process.emitWarning(
          `Не удалось разрешить сигнатуру ${file.id}:${fact.line} (${fact.name}): ${message}`,
          { type: "TypeScriptSignatureWarning" },
        );
      }
    }
  }
}
