/** Запись фактов и обновление разрешения с сохранением id. */
import type { Fact } from "../../code-index/fact-graph";
import { ResolutionMismatchError } from "../errors";
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";
import { createLibResolver } from "./fact-libraries";
import { factValues, resolutionValues } from "./fact-values";
import { writeFactCandidates } from "./fact-candidates";

export { loadLibIds, ensureLibs } from "./fact-libraries";

type FactIdentity = ReturnType<Writers["factIdentities"]["all"]>[number];

function sameIdentity(row: FactIdentity, fact: Fact): boolean {
  return (
    row.line === fact.line &&
    row.role === fact.role &&
    row.name === fact.name &&
    row.symbol === fact.symbol &&
    row.name_start === (fact.name_start ?? null) &&
    row.name_end === (fact.name_end ?? null) &&
    row.reference_kind === (fact.referenceKind ?? null)
  );
}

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

export function rewriteResolutionOnly(
  writers: Writers,
  repoName: string,
  maps: RepoMaps,
  fileIds: string[],
  libIds: Map<string, bigint>,
): void {
  const resolveLib = createLibResolver(maps.libs ?? [], libIds);

  for (const file of fileIds) {
    const rows = writers.factIdentities.all(repoName, file);
    const facts = maps.factsMap[file]?.facts ?? [];

    if (rows.length !== facts.length) {
      throw new ResolutionMismatchError(
        `resolution-only facts changed: ${repoName}/${file}`,
      );
    }

    for (const [index, row] of rows.entries()) {
      const fact = facts[index];

      if (!fact || !sameIdentity(row, fact)) {
        throw new ResolutionMismatchError(
          `resolution-only identity changed: ${repoName}/${file}`,
        );
      }

      writers.updateResolution.run({
        ...resolutionValues(
          writers,
          fact,
          resolveLib(fact),
        ),
        id: row.id,
      });

      writers.deleteCandidates.run(row.id);

      writeFactCandidates(
        writers,
        row.id,
        repoName,
        fact,
        resolveLib,
      );
    }
  }
}
