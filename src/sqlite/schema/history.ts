/** История изменений, авторство и связи с задачами. */
export const DECL_LINE_FILE_INDEX = {
  name: "decl_line_file",
  sql: "CREATE INDEX decl_line_file ON decl_line(repo, file)",
} as const;

/** Имя сохраняется для совместимого обслуживания существующих баз. */
export const SHA_POINT_FILE_INDEX = {
  name: "sha_point_file_symbol",
  sql: "CREATE INDEX sha_point_file_symbol ON sha_point(repo, file)",
} as const;

export const COMMIT_ISSUE_INDEX = {
  name: "commit_issue_issue_sha",
  sql: "CREATE INDEX commit_issue_issue_sha ON commit_issue(repo, issue_id, sha)",
} as const;

export const HISTORY_SCHEMA_SQL = `
CREATE TABLE "commit" (
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  author TEXT NOT NULL,
  at TEXT NOT NULL,
  message TEXT NOT NULL,
  PRIMARY KEY (repo, sha),
  FOREIGN KEY (repo) REFERENCES repo(name) ON DELETE CASCADE
) STRICT;

CREATE TABLE blame (
  repo TEXT NOT NULL,
  file TEXT NOT NULL,
  start INTEGER NOT NULL,
  end INTEGER NOT NULL,
  sha TEXT NOT NULL,
  PRIMARY KEY (repo, file, start),
  FOREIGN KEY (repo, file) REFERENCES file(repo, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE decl_line (
  repo TEXT NOT NULL,
  symbol TEXT NOT NULL,
  file TEXT NOT NULL,
  line_start INTEGER NOT NULL,
  line_end INTEGER NOT NULL,
  PRIMARY KEY (repo, symbol),
  FOREIGN KEY (repo, file) REFERENCES file(repo, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE sha_point (
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  file TEXT NOT NULL,
  symbol TEXT NOT NULL,
  PRIMARY KEY (repo, sha, file, symbol),
  FOREIGN KEY (repo, sha) REFERENCES "commit"(repo, sha) ON DELETE CASCADE
) STRICT;

CREATE TABLE issue (
  repo TEXT NOT NULL,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  url TEXT NOT NULL,
  PRIMARY KEY (repo, id),
  FOREIGN KEY (repo) REFERENCES repo(name) ON DELETE CASCADE
) STRICT;

CREATE TABLE commit_issue (
  repo TEXT NOT NULL,
  sha TEXT NOT NULL,
  issue_id TEXT NOT NULL,
  PRIMARY KEY (repo, sha, issue_id),
  FOREIGN KEY (repo, sha) REFERENCES "commit"(repo, sha) ON DELETE CASCADE
) STRICT;

CREATE INDEX blame_sha ON blame(repo, sha);
${DECL_LINE_FILE_INDEX.sql};
${SHA_POINT_FILE_INDEX.sql};
${COMMIT_ISSUE_INDEX.sql};

`;
