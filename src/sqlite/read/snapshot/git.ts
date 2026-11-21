import type { GitMap } from "../../../code-index/git";
import type { IndexDb } from "../../open";

function readCommits(db: IndexDb, repo: string): GitMap["commits"] {
  const rows = db
    .prepare(
      'SELECT sha, author, at, message FROM "commit" WHERE repo = ? ORDER BY sha',
    )
    .all(repo) as {
    sha: string;
    author: string;
    at: string;
    message: string;
  }[];

  const commits: GitMap["commits"] = {};

  for (const { sha, ...commit } of rows) commits[sha] = commit;

  return commits;
}

function readBlame(db: IndexDb, repo: string): GitMap["blame"] {
  const rows = db
    .prepare(
      "SELECT file, start, end, sha FROM blame WHERE repo = ? ORDER BY file, start",
    )
    .all(repo) as { file: string; start: number; end: number; sha: string }[];

  const blame: GitMap["blame"] = {};

  for (const { file, ...range } of rows) (blame[file] ??= []).push(range);

  return blame;
}

function readDeclLines(db: IndexDb, repo: string): GitMap["decl_lines"] {
  const rows = db
    .prepare(
      "SELECT symbol, file, line_start, line_end FROM decl_line WHERE repo = ? ORDER BY symbol",
    )
    .all(repo) as {
    symbol: string;
    file: string;
    line_start: number;
    line_end: number;
  }[];

  const lines: GitMap["decl_lines"] = {};

  for (const row of rows) lines[row.symbol] = row;

  return lines;
}

function readShaPoints(db: IndexDb, repo: string): GitMap["sha_points"] {
  const rows = db
    .prepare(
      "SELECT sha, file, symbol FROM sha_point WHERE repo = ? ORDER BY rowid",
    )
    .all(repo) as { sha: string; file: string; symbol: string }[];

  const points: GitMap["sha_points"] = {};

  for (const { sha, ...point } of rows) (points[sha] ??= []).push(point);

  return points;
}

export function readGit(db: IndexDb, repo: string): GitMap {
  return {
    commits: readCommits(db, repo),
    blame: readBlame(db, repo),
    decl_lines: readDeclLines(db, repo),
    sha_points: readShaPoints(db, repo),
  };
}
