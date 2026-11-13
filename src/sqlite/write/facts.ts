/** Запись фактов и обновление разрешения с сохранением id. */
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";
import { createLibResolver } from "./fact-libraries";
import { factValues } from "./fact-values";
import { writeFactCandidates } from "./fact-candidates";

export { loadLibIds, ensureLibs } from "./fact-libraries";
export { rewriteResolutionOnly } from "./resolution";

export function writeFacts(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
  libIds: Map<string, bigint>,
): void {
  const resolveLib = createLibResolver(maps.libs ?? [], libIds);

  for (const id of fileIds) {
    const facts = maps.factsMap[id]?.facts ?? [];
    const fileId = writers.dictionary.file(repoName, id);

    for (const fact of facts) {
      writers.references?.beginFact();

      const info = writers.insertFact.run({
        repo: repoName,
        file_id: fileId,
        ...factValues(
          writers,
          fact,
          resolveLib(fact),
        ),
      });

      writeFactCandidates(
        writers,
        info.lastInsertRowid,
        repoName,
        fact,
        resolveLib,
      );

      if (fact.role === "decl") {
        writers.insertDecl.run(
          info.lastInsertRowid,
          fact.signature ?? null,
          fact.span_start ?? null,
          fact.span_end ?? null,
          fact.importBinding?.source ?? null,
          fact.importBinding?.importedName ?? null,
          fact.importBinding?.typeOnly === true ? 1 : null,
        );
      }
    }
  }
}
