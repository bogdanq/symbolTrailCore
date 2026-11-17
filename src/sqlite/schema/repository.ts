/** Репозитории, файлы, импорты и экспортируемые адреса. */
export const REPOSITORY_SCHEMA_SQL = `
CREATE TABLE repo (
  name TEXT PRIMARY KEY,
  root TEXT NOT NULL,
  pkg TEXT,
  at TEXT NOT NULL,
  head_sha TEXT
) STRICT;

CREATE TABLE file (
  repo TEXT NOT NULL,
  id TEXT NOT NULL,
  abs_path TEXT NOT NULL,
  tag TEXT CHECK (tag IS NULL OR tag = 'test'),
  content_hash TEXT,
  size INTEGER,
  mtime_ns TEXT,
  PRIMARY KEY (repo, id),
  FOREIGN KEY (repo) REFERENCES repo(name) ON DELETE CASCADE
) STRICT;

CREATE TABLE file_edge (
  id INTEGER PRIMARY KEY,
  repo TEXT NOT NULL,
  from_file TEXT NOT NULL,
  to_file TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('import', 'reexport')),
  line INTEGER,
  to_repo TEXT,
  side_effect INTEGER
    CHECK (side_effect IS NULL OR side_effect = 1)
    CHECK (side_effect IS NULL OR kind = 'import'),
  import_range TEXT CHECK (import_range IS NULL OR json_valid(import_range)),
  FOREIGN KEY (repo, from_file) REFERENCES file(repo, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE edge_specifier (
  edge_id INTEGER NOT NULL,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  line INTEGER,
  PRIMARY KEY (edge_id, ord),
  FOREIGN KEY (edge_id) REFERENCES file_edge(id) ON DELETE CASCADE
) STRICT;

CREATE TABLE export (
  repo TEXT NOT NULL,
  file TEXT NOT NULL,
  name TEXT NOT NULL,
  decl_file TEXT NOT NULL,
  line INTEGER NOT NULL,
  decl_offset INTEGER CHECK (decl_offset IS NULL OR decl_offset >= 0),
  PRIMARY KEY (repo, file, name),
  FOREIGN KEY (repo, file) REFERENCES file(repo, id) ON DELETE CASCADE
) STRICT;

CREATE INDEX file_edge_from ON file_edge(repo, from_file);
CREATE INDEX file_edge_in_same ON file_edge(repo, to_file) WHERE to_repo IS NULL;
CREATE INDEX file_edge_in_other ON file_edge(to_repo, to_file) WHERE to_repo IS NOT NULL;
CREATE INDEX edge_specifier_name ON edge_specifier(name);
`;

/** Чтения и инвалидирование; CAST сохраняет текстовый тип адреса ребра. */
export const REPOSITORY_READ_INDEXES = [
  {
    name: "file_abs_path",
    sql: "CREATE INDEX file_abs_path ON file(abs_path)",
  },
  {
    name: "file_edge_target",
    sql: `CREATE INDEX file_edge_target ON file_edge(
      CAST(COALESCE(to_repo, repo) AS TEXT), to_file, kind
    )`,
  },
  {
    name: "export_decl_target",
    sql: `CREATE INDEX export_decl_target ON export(decl_file, repo)
      WHERE decl_offset IS NOT NULL`,
  },
] as const;
