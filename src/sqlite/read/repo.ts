/** readRepo и короткие выборки по repo. Кэш живёт до writeRepo этого имени. */
import type { RepoEdge } from "../../code-index/file-graph/types";
import type { IndexDb } from "../open";
import { cachedRepo, rememberRepo } from "../connection/repo-cache.ts";
import type { RepoListRow, RepoSnapshot } from "../types";
import { readSnapshot } from "./snapshot";

/** Кэш по (path базы, repo). Повтор без writeRepo SQL не выполняет. */
export function readRepo(
  db: IndexDb,
  repoName: string,
): RepoSnapshot | undefined {
  const hit = cachedRepo(db, repoName);

  if (hit) return hit;

  const snap = readSnapshot(db, repoName);

  if (snap)
    rememberRepo(
      db,
      repoName,
      snap,
    );

  return snap;
}

export function listRepos(db: IndexDb): RepoListRow[] {
  const rows = db
    .prepare("SELECT name, root, pkg, at FROM repo ORDER BY name")
    .all() as {
    name: string;
    root: string;
    pkg: string | null;
    at: string;
  }[];

  if (rows.length === 0) return [];

  const outEdges = db
    .prepare(
      `SELECT repo, to_repo AS "to", kind, COUNT(*) AS n
     FROM file_edge
     WHERE to_repo IS NOT NULL
     GROUP BY repo, to_repo, kind
     ORDER BY repo, to_repo, kind`,
    )
    .all() as (RepoEdge & { repo: string })[];

  const grouped = new Map<string, RepoEdge[]>();

  for (const { repo, ...edge } of outEdges) {
    const group = grouped.get(repo) ?? [];
    group.push(edge);
    grouped.set(repo, group);
  }

  return rows.map((row) => {
    const next: RepoListRow = { name: row.name, root: row.root, at: row.at };

    if (row.pkg != null) next.pkg = row.pkg;

    const out = grouped.get(row.name);

    if (out?.length) next.out = out;

    return next;
  });
}
