/** Адрес кандидата хранится один раз; места использования содержат только его ID. */
import type { Fact } from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import { prepareCandidateTargetWriters } from "./statements/candidate-targets.ts";

type IndexedCandidate = Extract<
  NonNullable<Fact["targetCandidates"]>["targets"][number],
  { kind: "indexed" }
>;

export function pruneCandidateTargets(db: IndexDb): void {
  db.prepare(
    `
    DELETE FROM candidate_target WHERE NOT EXISTS (
      SELECT 1 FROM fact_target_candidates c
      WHERE c.target_id = candidate_target.id
    )
  `,
  ).run();
}

export function createCandidateTargets(db: IndexDb) {
  const { insert, selectIndexed, selectLibrary } =
    prepareCandidateTargetWriters(db);

  const ids = new Map<string, bigint>();

  const remember = (
    key: string,
    parameters: (string | bigint | null)[],
  ): bigint => {
    const cached = ids.get(key);

    if (cached != null) return cached;

    const [kind, repo, file, symbol, category, lib] = parameters;

    const row = (insert.get(...parameters) ??
      (kind === "indexed"
        ? selectIndexed.get(
            repo,
            file,
            symbol,
            category,
          )
        : selectLibrary.get(lib))) as { id: bigint } | undefined;

    if (!row) throw new Error("Не найден адрес кандидата");

    ids.set(key, row.id);

    return row.id;
  };

  return {
    indexed(target: IndexedCandidate, sourceRepo: string): bigint {
      const address = [
        target.repo ?? sourceRepo,
        target.file,
        target.symbol,
        target.target,
      ];

      return remember(`indexed:${JSON.stringify(address)}`, [
        "indexed",
        ...address,
        null,
      ]);
    },
    library(libId: bigint): bigint {
      return remember(`library:${libId}`, [
        "library",
        null,
        null,
        null,
        null,
        libId,
      ]);
    },
  };
}
