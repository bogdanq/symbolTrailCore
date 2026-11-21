/** Индексы библиотек и кандидаты восстанавливаются одним декодером SQL-среза. */
import type { Fact } from "../../code-index/fact-graph";
import { libraryCardFromRow } from "../library-card";
import type { IndexDb } from "../open";
import { candidateFromSqlRow, readCandidateRows } from "./fact-candidates";
import { factFromSqlRow, type FactSqlRow } from "./fact-row";
import {
  createLibraryReference,
  type RememberLibrary,
} from "./library-catalog";

export function createFactDecoder(
  db: IndexDb,
  rows: readonly FactSqlRow[],
  remember?: RememberLibrary,
): (row: FactSqlRow) => Fact {
  const candidates = readCandidateRows(db, rows);
  const repositories = new Set<string>();

  for (const row of rows) {
    if (
      row.lib_pkg != null ||
      candidates.get(row.id)?.some((candidate) => candidate.kind === "library")
    )
      repositories.add(row.repo);
  }

  const reference = createLibraryReference(
    db,
    [...repositories],
    remember,
  );

  return (row) => {
    const fact = factFromSqlRow(row, false);

    if (row.lib_pkg != null && row.lib_name != null) {
      fact.lib = reference(
        row.repo,
        libraryCardFromRow({
          pkg: row.lib_pkg,
          name: row.lib_name,
          signature: row.lib_signature,
          version: row.lib_version,
          symbol: row.lib_symbol,
        }),
      );
    }

    if (row.candidates_reason != null) {
      fact.targetCandidates = {
        reason: row.candidates_reason,
        complete: row.candidates_complete === 1,
        targets: (candidates.get(row.id) ?? []).map((candidate) =>
          candidateFromSqlRow(
            candidate,
            row.repo,
            reference,
          ),
        ),
      };
    }

    return fact;
  };
}
