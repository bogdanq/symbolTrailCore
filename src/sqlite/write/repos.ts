import type { IndexDb } from "../open";
import { forgetRepo } from "../connection/repo-cache.ts";
import { publishIndex } from "../publication";
import { withImmediate } from "../tx";
import { flushVectorChanges } from "./vectors.ts";
import { pruneFactStrings } from "./fact-dictionary.ts";
import { pruneCandidateTargets } from "./candidate-targets";
import { prepareRepoRemoval } from "./statements/repo-removal.ts";

/** Удаляет отсутствующие в выбранном наборе репозитории и ссылки на них одной транзакцией. */
export function removeUnselectedRepos(
  db: IndexDb,
  selectedNames: readonly string[],
): string[] {
  if (selectedNames.length === 0) {
    throw new Error(
      "repository reconciliation requires at least one selected root",
    );
  }

  const selected = new Set(selectedNames);

  const stored = db.prepare("SELECT name FROM repo ORDER BY name").all() as {
    name: string;
  }[];

  const removed = stored.filter((repo) => !selected.has(repo.name));

  if (removed.length === 0) return [];

  const statements = prepareRepoRemoval(db);

  withImmediate(db, () => {
    for (const repo of removed) {
      statements.deleteIncoming.run(repo.name);
      statements.clearOrigins.run(repo.name);
      statements.clearBindings.run(repo.name);
      statements.clearInitializers.run(repo.name);
      statements.markIncompleteCandidates.run(repo.name);
      statements.deleteCandidates.run(repo.name);
      statements.deleteRepo.run(repo.name);
    }

    flushVectorChanges(db);
    pruneCandidateTargets(db);
    pruneFactStrings(db);
    publishIndex(db);
  });

  for (const repo of stored) forgetRepo(db, repo.name);

  return removed.map((repo) => repo.name);
}
