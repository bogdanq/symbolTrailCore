import type { Fact } from "../../code-index/fact-graph";
import type { Writers } from "./writers";
import type { createLibResolver } from "./fact-libraries";
import { factCandidateIds } from "./fact-candidates";
import {
  DECL_INSERT_COLUMNS,
  CANDIDATE_INSERT_COLUMNS,
} from "./statements/facts.ts";
import { createInsertBatch } from "./insert-batch";

export function createFactLinks(
  writers: Writers,
  repoName: string,
  resolveLib: ReturnType<typeof createLibResolver>,
) {
  const declarations = createInsertBatch(
    writers.db,
    "decl",
    DECL_INSERT_COLUMNS,
  );

  const candidates = createInsertBatch(
    writers.db,
    "fact_target_candidates",
    CANDIDATE_INSERT_COLUMNS,
  );

  return {
    insert(lastId: bigint, pending: readonly Fact[]): void {
      const firstId = lastId - BigInt(pending.length - 1);

      for (const [index, fact] of pending.entries()) {
        const id = firstId + BigInt(index);

        const targets = factCandidateIds(
          writers,
          repoName,
          fact,
          resolveLib,
        );

        for (const [order, target] of targets.entries()) {
          candidates.add([id, order, target]);
        }

        if (fact.role === "decl") {
          declarations.add([
            id,
            fact.signature ?? null,
            fact.span_start ?? null,
            fact.span_end ?? null,
            fact.importBinding?.source ?? null,
            fact.importBinding?.importedName ?? null,
            fact.importBinding?.typeOnly === true ? 1 : null,
          ]);
        }
      }
    },
    flush(): void {
      declarations.flush();
      candidates.flush();
    },
  };
}
