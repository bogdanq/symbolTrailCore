/** Лёгкое чтение head_sha / content_hash для skip без полного readRepo. */
import type { IndexDb } from "../open";
import type { StoredRepoState } from "../types";
import { decodeConfiguration } from "../storage-codec";

export { readOutgoingEdges } from "./file-graph";
import { PARSE_CACHE_VERSION } from "../../code-index/run/parse/cache.ts";

export function readStoredRepoState(
  db: IndexDb,
  repoName: string,
): StoredRepoState | undefined {
  const repo = db
    .prepare("SELECT head_sha FROM repo WHERE name = ?")
    .get(repoName) as { head_sha: string | null } | undefined;

  if (!repo) return undefined;

  const rows = db
    .prepare(
      `SELECT f.id, f.abs_path, f.content_hash, f.size, f.mtime_ns,
              p.file AS parsed
       FROM file f
       LEFT JOIN file_parse p
         ON p.repo = f.repo AND p.file = f.id
         AND p.version = ? AND p.content_hash = f.content_hash
       WHERE f.repo = ?
       ORDER BY f.id`,
    )
    .all(PARSE_CACHE_VERSION, repoName) as {
    id: string;
    abs_path: string;
    content_hash: string | null;
    size: number | null;
    mtime_ns: string | null;
    parsed: string | null;
  }[];

  const files: StoredRepoState["files"] = {};

  for (const row of rows) {
    files[row.id] = {
      contentHash: row.content_hash,
      absPath: row.abs_path,
      size: row.size,
      mtimeNs: row.mtime_ns,
    };
  }

  const watch = db
    .prepare("SELECT configuration FROM repo_watch WHERE repo = ?")
    .get(repoName) as { configuration: string } | undefined;

  return {
    headSha: repo.head_sha,
    parseMissing: rows.filter((row) => row.parsed == null).map((row) => row.id),
    files,
    ...(watch
      ? { configuration: decodeConfiguration(watch.configuration, repoName) }
      : {}),
  };
}

/** Строки blame для dirty-проверки sha. Тот же срез, что раньше готовили в пайплайне. */
export function readBlameFiles(
  db: IndexDb,
  repoName: string,
): { file: string; sha: string }[] {
  return db
    .prepare("SELECT DISTINCT file, sha FROM blame WHERE repo = ?")
    .all(repoName) as {
    file: string;
    sha: string;
  }[];
}

/** Локальные зависимости разрешения: импорт/реэкспорт, origin и известные кандидаты. */
export function readResolutionDependencies(
  db: IndexDb,
  repoName: string,
): { consumer: string; target: string }[] {
  return db
    .prepare(
      `
    SELECT from_file AS consumer, to_file AS target FROM file_edge
    WHERE repo = ? AND (to_repo IS NULL OR to_repo = repo)
    UNION
    SELECT file AS consumer, origin_file AS target FROM fact
    WHERE repo = ? AND origin_file IS NOT NULL AND origin_home = repo
      AND origin_file != file
    UNION
    SELECT f.file AS consumer, t.target_file AS target
    FROM fact_target_candidates c
    JOIN candidate_target t ON t.id = c.target_id
    JOIN fact f ON f.id = c.fact_id
    WHERE f.repo = ? AND t.kind = 'indexed' AND t.target_repo = f.repo
      AND t.target_file != f.file
  `,
    )
    .all(
      repoName,
      repoName,
      repoName,
    ) as { consumer: string; target: string }[];
}

/** Старые зависимости всех снимков, включая origin и кандидатов в другом репо. */
export function readWorldResolutionDependencies(db: IndexDb): {
  repo: string;
  consumer: string;
  targetRepo: string;
  target: string;
}[] {
  return db
    .prepare(
      `
    SELECT repo, from_file AS consumer, COALESCE(to_repo, repo) AS targetRepo,
           to_file AS target
    FROM file_edge
    UNION
    SELECT repo, file AS consumer, origin_home AS targetRepo, origin_file AS target
    FROM fact
    WHERE origin_file IS NOT NULL
      AND (origin_home != repo OR origin_file != file)
    UNION
    SELECT f.repo, f.file AS consumer, t.target_repo AS targetRepo,
           t.target_file AS target
    FROM fact_target_candidates c
    JOIN candidate_target t ON t.id = c.target_id
    JOIN fact f ON f.id = c.fact_id
    WHERE t.kind = 'indexed'
      AND (t.target_repo != f.repo OR t.target_file != f.file)
  `,
    )
    .all() as {
    repo: string;
    consumer: string;
    targetRepo: string;
    target: string;
  }[];
}

/** Счётчики отчёта без чтения строк фактов, рёбер и чанков. */
export function countRepoRows(
  db: IndexDb,
  repoName: string,
): { files: number; facts: number; edges: number } {
  const n = (sql: string) =>
    (db.prepare(sql).get(repoName) as { n: number } | undefined)?.n ?? 0;

  return {
    files: n("SELECT COUNT(*) AS n FROM file WHERE repo = ?"),
    facts: n("SELECT COUNT(*) AS n FROM fact_data WHERE repo = ?"),
    edges: n("SELECT COUNT(*) AS n FROM file_edge WHERE repo = ?"),
  };
}
