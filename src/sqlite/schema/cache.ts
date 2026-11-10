/** Публикация индекса, конфигурация наблюдения и бинарный кэш разбора. */
export const CACHE_SCHEMA_SQL = `
CREATE TABLE index_publication (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  revision TEXT
) STRICT;

INSERT INTO index_publication(singleton, revision) VALUES (1, NULL);

CREATE TABLE repo_watch (
  repo TEXT PRIMARY KEY REFERENCES repo(name) ON DELETE CASCADE,
  configuration TEXT NOT NULL
) STRICT;

CREATE TABLE file_parse (
  repo TEXT NOT NULL,
  file TEXT NOT NULL,
  version INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  payload BLOB NOT NULL,
  PRIMARY KEY (repo, file),
  FOREIGN KEY (repo, file) REFERENCES file(repo, id) ON DELETE CASCADE
) STRICT;

`;
