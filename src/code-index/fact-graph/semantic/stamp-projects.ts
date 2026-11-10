/** Семантические проходы выполняются отдельно для каждого TypeScript-проекта. */
import type { FactsMap } from "../model/types.ts";
import type { Node } from "../../file-graph/types.ts";
import type { TscSession } from "./session.ts";
import type { ImportOriginsByFile } from "../imports/types.ts";
import { originFiles } from "../resolution/paths.ts";
import {
  stampLikelyAny,
  anyReceiverFacts,
  stampOriginTsc,
  stampOverridesTsc,
} from "../typescript/stamp.ts";
import { stampOriginScip } from "../scip/stamp.ts";

export function stampInSession(
  fileMap: Record<string, Node>,
  factsMap: FactsMap,
  extractOnly: ReadonlySet<string> | undefined,
  session: TscSession,
  scopedSessions: Map<TscSession["project"], TscSession>,
  importedByFile?: ImportOriginsByFile,
): void {
  const groups = new Map<typeof session.project, Set<string>>();

  for (const file of originFiles(fileMap, extractOnly)) {
    const project = session.projectForFile?.(file.absPath) ?? session.project;
    const ids = groups.get(project) ?? new Set<string>();
    ids.add(file.id);
    groups.set(project, ids);
  }

  for (const [project, ids] of groups) {
    let scoped = scopedSessions.get(project);

    if (!scoped) {
      scoped = { ...session, project };
      scopedSessions.set(project, scoped);
    }

    // TSC уточняет origin и отношения переопределения в рамках проекта.
    stampOriginTsc(
      scoped,
      fileMap,
      factsMap,
      ids,
      importedByFile,
    );

    stampOverridesTsc(
      scoped,
      fileMap,
      factsMap,
      ids,
    );

    const anyReceivers = anyReceiverFacts(
      scoped,
      fileMap,
      factsMap,
      ids,
    );

    // SCIP заполняет оставшиеся origin; сигнатуры уточняют перегрузки.
    stampOriginScip(
      scoped,
      fileMap,
      factsMap,
      ids,
      anyReceivers,
    );

    // Отсутствующий тип при динамическом получателе остаётся вероятным any.
    stampLikelyAny(
      scoped,
      fileMap,
      factsMap,
      ids,
      anyReceivers,
    );
  }
}
