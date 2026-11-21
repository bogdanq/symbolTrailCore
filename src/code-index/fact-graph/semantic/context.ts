import type { FactsMap } from "../model/types.ts";
import { collectWriteSites, type WriteSites } from "./write-sites.ts";
import type { Node } from "../../file-graph/types.ts";
import type { ImportOriginsByFile } from "../imports/types.ts";
import type { TscWorld } from "./world.ts";
import { openTscSession, type TscSession } from "./session.ts";
import { closeAfterSemanticFailure } from "./errors.ts";
import { stampInSession } from "./stamp-projects.ts";
import type { TscProjectScope } from "./persistent-session.ts";

/** Сессия принадлежит одному исполнителю; полный набор файлов сохраняет inferred globals. */
export function createSemanticContext(
  fileMap: Record<string, Node>,
  world?: TscWorld,
  strict = false,
  onSessionOpen?: (milliseconds: number) => void,
  writeSites?: WriteSites,
  scope?: TscProjectScope,
) {
  let session: ReturnType<typeof openTscSession> | undefined;
  const scopedSessions = new Map<TscSession["project"], TscSession>();

  function close(): void {
    session?.close();
    session = undefined;
    scopedSessions.clear();
  }

  return {
    resolve(
      factsMap: FactsMap,
      ids?: ReadonlySet<string>,
      imports?: ImportOriginsByFile,
    ): void {
      if (!session) {
        const started = onSessionOpen ? performance.now() : 0;

        session = openTscSession(
          fileMap,
          undefined,
          world,
          strict,
          scope,
        );

        if (session) onSessionOpen?.(performance.now() - started);
      }

      if (!session) return;

      session.writeSites ??=
        writeSites ?? world?.writeSites ?? collectWriteSites(fileMap, factsMap);

      try {
        stampInSession(
          fileMap,
          factsMap,
          ids,
          session,
          scopedSessions,
          imports,
        );

        if (strict) session.checkHealth?.();
      }

      catch (error) {
        throw closeAfterSemanticFailure(error, close);
      }
    },

    close,
  };
}

export type SemanticContext = ReturnType<typeof createSemanticContext>;
