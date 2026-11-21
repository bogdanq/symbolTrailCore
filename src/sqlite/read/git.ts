/** Git metadata queries scoped to a repository. */
import type { GitCommit } from "../../code-index/git";
import type { SqlScope } from "../types";
import { factBatches } from "./fact-selection";
import { readStatement } from "./statement";

export type DeclRange = { file: string; line_start: number; line_end: number };

export function sqlDeclRangesOfFile(
  sql: SqlScope,
  file: string,
): (DeclRange & { symbol: string })[] {
  return sql.db
    .prepare(
      `SELECT symbol, file, line_start, line_end FROM decl_line
     WHERE repo = ? AND file = ? AND symbol IN (
       SELECT symbol FROM fact WHERE repo = ? AND file = ? AND role = 'decl'
     )`,
    )
    .all(
      sql.repo,
      file,
      sql.repo,
      file,
    ) as (DeclRange & { symbol: string })[];
}

export function sqlCommits(
  sql: SqlScope,
  shas: readonly string[],
): (GitCommit & { sha: string })[] {
  const commits: (GitCommit & { sha: string })[] = [];

  for (const batch of factBatches(
    [...new Set(shas)].map((sha) => [sql.repo, sha]),
  )) {
    const rows = readStatement(
      sql.db,
      `
      WITH selected(repo, sha) AS (VALUES ${batch.values})
      SELECT c.sha, c.author, c.at, c.message FROM selected s
      JOIN "commit" c ON c.repo = s.repo AND c.sha = s.sha
    `,
    ).all(...batch.parameters) as (GitCommit & { sha: string })[];

    commits.push(...rows);
  }

  return commits;
}

export function sqlShaPoints(
  sql: SqlScope,
  sha: string,
): { file: string; symbol: string }[] {
  return sql.db
    .prepare(
      `SELECT file, symbol FROM sha_point
       WHERE repo = ? AND sha = ?
       ORDER BY rowid`,
    )
    .all(sql.repo, sha) as { file: string; symbol: string }[];
}

export function sqlBlameShas(
  sql: SqlScope,
  file: string,
  lineStart: number,
  lineEnd: number,
): string[] {
  const rows = sql.db
    .prepare(
      `SELECT sha FROM blame
       WHERE repo = ? AND file = ?
         AND end >= ? AND start <= ?
       ORDER BY start`,
    )
    .all(
      sql.repo,
      file,
      lineStart,
      lineEnd,
    ) as { sha: string }[];

  const seen = new Set<string>();
  const out: string[] = [];

  for (const row of rows) {
    if (seen.has(row.sha)) continue;

    seen.add(row.sha);
    out.push(row.sha);
  }

  return out;
}

export function sqlBlameAtLine(
  sql: SqlScope,
  file: string,
  line: number,
): string | undefined {
  const row = sql.db
    .prepare(
      `SELECT sha FROM blame
       WHERE repo = ? AND file = ? AND start <= ? AND ? <= end
       LIMIT 1`,
    )
    .get(
      sql.repo,
      file,
      line,
      line,
    ) as { sha: string } | undefined;

  return row?.sha;
}

export function sqlDeclLines(
  sql: SqlScope,
  symbol: string,
): { file: string; line_start: number; line_end: number } | undefined {
  return sql.db
    .prepare(
      `SELECT file, line_start, line_end FROM decl_line
       WHERE repo = ? AND symbol = ?`,
    )
    .get(sql.repo, symbol) as
    { file: string; line_start: number; line_end: number } | undefined;
}

export function sqlCommit(sql: SqlScope, sha: string): GitCommit | undefined {
  const row = sql.db
    .prepare(
      `SELECT author, at, message FROM "commit" WHERE repo = ? AND sha = ?`,
    )
    .get(sql.repo, sha) as
    { author: string; at: string; message: string } | undefined;

  return row;
}
