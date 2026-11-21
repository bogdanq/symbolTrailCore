import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { CursorPage, Page } from "../src/api/common/types.ts";
import type { SymbolCommit } from "../src/api/symbols/types.ts";
import type { PageQuery } from "./page.ts";
import { SliceNotFound } from "./sql-util.ts";

const COMMITS_FROM = `FROM "commit" c WHERE c.repo = :repo AND EXISTS (
  SELECT 1 FROM sha_point p WHERE p.repo = c.repo AND p.sha = c.sha
    AND p.file = :file AND p.symbol = :symbol
)`;

export function readCommits(
  db: IndexDb,
  repo: string,
  file: string,
  symbol: string,
  query: PageQuery,
): Page<SymbolCommit> {
  const args = { repo, file, symbol };

  const count = db
    .prepare<typeof args, { n: number }>(`SELECT COUNT(*) AS n ${COMMITS_FROM}`)
    .get(args);

  if (!count) throw new Error("count");

  const items = db
    .prepare<
      typeof args & { limit: number; offset: number },
      Omit<SymbolCommit, "issues" | "nextCursor">
    >(
      `SELECT c.sha, c.author, c.at, c.message ${COMMITS_FROM}
    ORDER BY c.at DESC, c.sha LIMIT :limit OFFSET :offset`,
    )
    .all({
      ...args,
      limit: query.pageSize,
      offset: Math.min(query.page * query.pageSize, Number.MAX_SAFE_INTEGER),
    });

  const issues = new Map<string, string[]>();

  if (items.length > 0) {
    const rows = db
      .prepare<unknown[], { sha: string; issue_id: string }>(
        `
      WITH ranked AS (
        SELECT sha, issue_id,
          ROW_NUMBER() OVER (PARTITION BY sha ORDER BY issue_id) AS position
        FROM commit_issue WHERE repo = ? AND sha IN (${items.map(() => "?").join(",")})
      ) SELECT sha, issue_id FROM ranked WHERE position <= ? ORDER BY sha, issue_id
    `,
      )
      .all(
        repo,
        ...items.map((item) => item.sha),
        query.pageSize + 1,
      );

    for (const row of rows) {
      const list = issues.get(row.sha) ?? [];
      list.push(row.issue_id);
      issues.set(row.sha, list);
    }
  }

  return {
    items: items.map((item) => {
      const all = issues.get(item.sha) ?? [];
      const visible = all.slice(0, query.pageSize);

      return {
        ...item,
        issues: visible,
        nextCursor:
          all.length > query.pageSize ? (visible.at(-1) ?? null) : null,
      };
    }),
    total: count.n,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export function readCommitIssues(
  db: IndexDb,
  repo: string,
  sha: string,
  query: PageQuery,
): CursorPage<string> {
  const exists = db
    .prepare<[string, string], { sha: string }>(
      'SELECT sha FROM "commit" WHERE repo = ? AND sha = ?',
    )
    .get(repo, sha);

  if (!exists) throw new SliceNotFound();

  const rows = db
    .prepare<
      { repo: string; sha: string; cursor: string | null; limit: number },
      { issue_id: string }
    >(
      `SELECT issue_id FROM commit_issue WHERE repo = :repo AND sha = :sha
    AND (:cursor IS NULL OR issue_id > :cursor) ORDER BY issue_id LIMIT :limit`,
    )
    .all({ repo, sha, cursor: query.cursor, limit: query.pageSize + 1 });

  const items = rows.slice(0, query.pageSize).map((row) => row.issue_id);

  return {
    items,
    nextCursor: rows.length > query.pageSize ? (items.at(-1) ?? null) : null,
  };
}
