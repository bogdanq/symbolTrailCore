/** Точная дельта разрешения сохраняет ID фактов и прежние наборы кандидатов. */
import type { Fact } from "../../code-index/fact-graph";
import { ResolutionMismatchError } from "../errors";
import type { RepoMaps } from "../types";
import type { Writers } from "./writers";
import { createLibResolver } from "./fact-libraries";
import {
  RESOLUTION_COLUMNS,
  resolutionValues,
  type ResolutionValues,
} from "./fact-values";
import { writeFactCandidates } from "./fact-candidates";

type StoredFact = ReturnType<Writers["factIdentities"]["all"]>[number];

function sameIdentity(row: StoredFact, fact: Fact): boolean {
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

function sameResolution(row: StoredFact, values: ResolutionValues): boolean {
  // Точная строка сокращает передачу полей из SQLite; большие ID остаются строками.
  const current = RESOLUTION_COLUMNS.map((column) => {
    const value = values[column];

    return typeof value === "bigint" ? value.toString() : value;
  });

  return row.resolution === JSON.stringify(current);
}

function storedCandidates(
  writers: Writers,
  repo: string,
  file: string,
): Map<number, string[]> {
  const grouped = new Map<number, string[]>();

  for (const row of writers.factCandidates.all(repo, file)) {
    const ids = grouped.get(row.fact_id) ?? [];
    ids.push(row.target_id);
    grouped.set(row.fact_id, ids);
  }

  return grouped;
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

    const candidates = storedCandidates(
      writers,
      repoName,
      file,
    );

    for (const [index, row] of rows.entries()) {
      const fact = facts[index];

      if (!fact || !sameIdentity(row, fact)) {
        throw new ResolutionMismatchError(
          `resolution-only identity changed: ${repoName}/${file}`,
        );
      }

      const values = resolutionValues(
        writers,
        fact,
        resolveLib(fact),
      );

      if (!sameResolution(row, values)) {
        writers.updateResolution.run({ ...values, id: row.id });
      }

      writeFactCandidates(
        writers,
        row.id,
        repoName,
        fact,
        resolveLib,
        candidates.get(row.id) ?? [],
      );
    }
  }
}
