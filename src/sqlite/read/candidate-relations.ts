/** Возможные использования читаются отдельно от подтверждённых origin/lib-связей. */
import type { LibCard } from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import type { DeclarationTarget, StoredDecl } from "../types";
import {
  libraryIdentityMatch,
  libraryIdentityParameters,
} from "../library-card";
import { FACT_SELECT, type FactSqlRow } from "./fact-row";
import { declarationsFromRows } from "./fact-results";
import { readStatement } from "./statement";
import { factBatches } from "./fact-selection";

export type CandidateTarget =
  | { kind: "indexed"; repo: string; file: string; symbol: string }
  | { kind: "library"; card: LibCard };

export type CandidateUsageCount = { target: DeclarationTarget; count: number };

export function sqlFactsByCandidate(
  db: IndexDb,
  target: CandidateTarget,
  repositories: readonly string[],
): StoredDecl[] {
  if (repositories.length === 0) return [];

  const parameters =
    target.kind === "indexed"
      ? [target.repo, target.file, target.symbol]
      : libraryIdentityParameters(target.card);

  const match =
    target.kind === "indexed"
      ? `t.kind = 'indexed' AND t.target_repo = ?
       AND t.target_file = ? AND t.target_symbol = ?`
      : `t.kind = 'library' AND ${libraryIdentityMatch("candidate_lib")}`;

  const rows = readStatement(
    db,
    `${FACT_SELECT}
     WHERE f.repo IN (SELECT value FROM json_each(?))
       AND f.id IN (
         SELECT c.fact_id FROM candidate_target t
         JOIN fact_target_candidates c ON c.target_id = t.id
         LEFT JOIN lib candidate_lib ON candidate_lib.id = t.lib_id
         WHERE ${match}
       )
     ORDER BY f.id`,
  ).all(JSON.stringify(repositories), ...parameters) as FactSqlRow[];

  return declarationsFromRows(db, rows);
}

export function sqlCandidateUsageCounts(
  db: IndexDb,
  targets: readonly DeclarationTarget[],
  repositories: readonly string[],
): CandidateUsageCount[] {
  const unique = new Map<string, DeclarationTarget>();

  for (const target of targets)
    unique.set(
      JSON.stringify([target.repo, target.file, target.symbol]),
      target,
    );

  const result: CandidateUsageCount[] = [];

  const addresses = [...unique.values()].map(
    (target) => [target.repo, target.file, target.symbol] as const,
  );

  for (const batch of factBatches(addresses)) {
    const rows = readStatement(
      db,
      `WITH targets(repo, file, symbol) AS (VALUES ${batch.values})
       SELECT t.repo, t.file, t.symbol, (
         SELECT COUNT(DISTINCT c.fact_id)
         FROM candidate_target ct
         JOIN fact_target_candidates c ON c.target_id = ct.id
         JOIN fact_data f ON f.id = c.fact_id
         WHERE ct.kind = 'indexed' AND ct.target_repo = t.repo
           AND ct.target_file = t.file AND ct.target_symbol = t.symbol
           AND f.repo IN (SELECT value FROM json_each(?))
       ) AS count FROM targets t`,
    ).all(...batch.parameters, JSON.stringify(repositories)) as {
      repo: string;
      file: string;
      symbol: string;
      count: number;
    }[];

    for (const { count, ...target } of rows) result.push({ target, count });
  }

  return result;
}
