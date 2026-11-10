/** Одно пакетное чтение кандидатов для выбранного среза фактов. */
import type {
  OriginTarget,
  TargetCandidate,
} from "../../code-index/fact-graph";
import { libraryCardFromRow, type LibraryCardSqlRow } from "../library-card";
import type { IndexDb } from "../open";
import type { FactSqlRow } from "./fact-row";
import { readStatement } from "./statement";
import type { LibraryReference } from "./library-catalog";

export type CandidateSqlRow = { fact_id: number } & (
  | {
      kind: "indexed";
      target_file: string;
      target_symbol: string;
      target_repo: string;
      target_category: Exclude<OriginTarget, "unresolved">;
    }
  | ({ kind: "library" } & LibraryCardSqlRow)
);

export function candidateFromSqlRow(
  candidate: CandidateSqlRow,
  repo: string,
  reference: LibraryReference,
): TargetCandidate {
  if (candidate.kind === "indexed") {
    return {
      kind: "indexed",
      file: candidate.target_file,
      symbol: candidate.target_symbol,
      ...(candidate.target_repo !== repo
        ? { repo: candidate.target_repo }
        : {}),
      target: candidate.target_category,
    };
  }

  return {
    kind: "library",
    lib: reference(repo, libraryCardFromRow(candidate)),
  };
}

export function readCandidateRows(
  db: IndexDb,
  facts: readonly FactSqlRow[],
): Map<number, CandidateSqlRow[]> {
  const ids = new Set<number>();
  const grouped = new Map<number, CandidateSqlRow[]>();

  for (const fact of facts) {
    if (fact.candidates_reason != null) ids.add(fact.id);
  }

  if (ids.size === 0) return grouped;

  const rows = readStatement(
    db,
    `SELECT c.fact_id, t.kind, t.target_file, t.target_symbol,
            t.target_repo, t.target_category,
            l.pkg, l.name, l.signature, l.version, l.symbol
     FROM fact_target_candidates c
     JOIN candidate_target t ON t.id = c.target_id
     LEFT JOIN lib l ON l.id = t.lib_id
     WHERE c.fact_id IN (SELECT value FROM json_each(?))
     ORDER BY c.fact_id, c.ord`,
  ).all(JSON.stringify([...ids])) as CandidateSqlRow[];

  for (const row of rows) {
    const group = grouped.get(row.fact_id) ?? [];
    group.push(row);
    grouped.set(row.fact_id, group);
  }

  return grouped;
}
