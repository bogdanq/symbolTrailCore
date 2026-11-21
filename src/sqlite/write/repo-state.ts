/** Публикация нового HEAD без перезаписи неизменившихся слоёв репозитория. */
import type { IndexDb } from "../open";
import { withImmediate } from "../tx";
import { publishIndex } from "../publication";
import { headShaOf } from "./planning/source-state.ts";
import { UPDATE_HEAD_SQL } from "./statements/repos.ts";

export function updateHeadSha(
  db: IndexDb,
  repoName: string,
  root: string,
  headSha?: string | null,
): void {
  const sha = headSha === undefined ? headShaOf(root) : headSha;

  if (!sha) return;

  withImmediate(db, () => {
    const updated = db.prepare(UPDATE_HEAD_SQL).run(
      sha,
      repoName,
      sha,
    );

    if (updated.changes) publishIndex(db);
  });
}
