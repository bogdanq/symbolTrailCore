/** Физическое хранение фактов, адресных словарей и метаданных объявлений. */
export const CANDIDATE_TARGET_LIBRARY_INDEX = {
  name: "candidate_target_library",
  sql: `CREATE UNIQUE INDEX candidate_target_library ON candidate_target(lib_id)
    WHERE lib_id IS NOT NULL`,
} as const;

export const FACT_STRING_COLUMNS = [
  "symbol",
  "in_function",
  "in_class",
  "parent",
  "origin_file",
  "origin_symbol",
  "overrides",
  "binding_file",
  "binding_symbol",
  "initialized_by",
] as const;

export const FACT_TABLES_SQL = `
CREATE TABLE lib (
  id INTEGER PRIMARY KEY,
  repo TEXT NOT NULL,
  pkg TEXT NOT NULL,
  name TEXT NOT NULL,
  signature TEXT,
  version TEXT,
  symbol TEXT,
  FOREIGN KEY (repo) REFERENCES repo(name) ON DELETE CASCADE
) STRICT;

CREATE UNIQUE INDEX lib_identity ON lib(
  repo, pkg, name, COALESCE(signature, ''),
  COALESCE(version, ''), COALESCE(symbol, '')
);

CREATE TABLE fact_string (
  id INTEGER PRIMARY KEY,
  value TEXT NOT NULL UNIQUE,
  refs INTEGER NOT NULL DEFAULT 0 CHECK (refs >= 0)
) STRICT;

CREATE INDEX fact_string_unused ON fact_string(id) WHERE refs = 0;

CREATE TABLE fact_file (
  id INTEGER PRIMARY KEY,
  repo TEXT NOT NULL,
  file TEXT NOT NULL,
  UNIQUE (repo, file),
  UNIQUE (repo, id),
  FOREIGN KEY (repo, file) REFERENCES file(repo, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE fact_data (
  id INTEGER PRIMARY KEY,
  repo TEXT NOT NULL,
  file_id INTEGER NOT NULL,
  line INTEGER NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('decl', 'call', 'ref', 'type')),
  name TEXT NOT NULL,
  symbol_id INTEGER NOT NULL REFERENCES fact_string(id),
  decl_kind TEXT,
  in_function_id INTEGER REFERENCES fact_string(id),
  in_class_id INTEGER REFERENCES fact_string(id),
  parent_id INTEGER REFERENCES fact_string(id),
  origin_file_id INTEGER REFERENCES fact_string(id),
  origin_symbol_id INTEGER REFERENCES fact_string(id),
  origin_repo TEXT,
  origin_home TEXT GENERATED ALWAYS AS (COALESCE(origin_repo, repo)) STORED,
  likely TEXT,
  object TEXT,
  is_new INTEGER,
  guard TEXT,
  access TEXT CHECK (access IS NULL OR access IN ('read', 'write')),
  jsx_attr TEXT,
  overrides_id INTEGER REFERENCES fact_string(id),
  args_json TEXT,
  lib_id INTEGER,
  name_start INTEGER,
  name_end INTEGER,
  reference_kind TEXT CHECK (
    reference_kind IS NULL OR reference_kind = 'property-key'
  ),
  call_start INTEGER,
  call_end INTEGER,
  origin_source TEXT CHECK (
    origin_source IS NULL OR
    origin_source IN ('local', 'import', 'typescript', 'signature', 'scip')
  ),
  origin_target TEXT CHECK (
    origin_target IS NULL OR
    origin_target IN ('declaration', 'binding', 'contract', 'unresolved')
  ),
  binding_file_id INTEGER REFERENCES fact_string(id),
  binding_symbol_id INTEGER REFERENCES fact_string(id),
  binding_repo TEXT,
  initialized_by_id INTEGER REFERENCES fact_string(id),
  initialized_by_repo TEXT,
  candidates_reason TEXT CHECK (
    candidates_reason IS NULL OR candidates_reason IN ('union', 'intersection', 'scip')
  ),
  candidates_complete INTEGER CHECK (
    candidates_complete IS NULL OR candidates_complete IN (0, 1)
  ),
  CHECK ((candidates_reason IS NULL) = (candidates_complete IS NULL)),
  CHECK ((origin_source IS NULL) = (origin_target IS NULL)),
  CHECK (initialized_by_id IS NULL OR role = 'decl'),
  CHECK (initialized_by_repo IS NULL OR initialized_by_id IS NOT NULL),
  CHECK (origin_source IS NULL OR origin_file_id IS NOT NULL),
  FOREIGN KEY (repo, file_id) REFERENCES fact_file(repo, id) ON DELETE CASCADE
) STRICT;

CREATE TABLE candidate_target (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('indexed', 'library')),
  target_file TEXT,
  target_symbol TEXT,
  target_repo TEXT,
  target_category TEXT CHECK (
    target_category IS NULL OR target_category IN ('declaration', 'binding', 'contract')
  ),
  lib_id INTEGER REFERENCES lib(id) ON DELETE CASCADE,
  CHECK (
    (kind = 'indexed' AND target_file IS NOT NULL AND target_symbol IS NOT NULL
      AND target_repo IS NOT NULL AND target_category IS NOT NULL AND lib_id IS NULL)
    OR
    (kind = 'library' AND target_file IS NULL AND target_symbol IS NULL
      AND target_repo IS NULL AND target_category IS NULL AND lib_id IS NOT NULL)
  )
) STRICT;

CREATE UNIQUE INDEX candidate_target_indexed ON candidate_target(
  target_repo, target_file, target_symbol, target_category
) WHERE kind = 'indexed';

${CANDIDATE_TARGET_LIBRARY_INDEX.sql};

CREATE TABLE fact_target_candidates (
  fact_id INTEGER NOT NULL REFERENCES fact_data(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL CHECK (ord >= 0),
  target_id INTEGER NOT NULL REFERENCES candidate_target(id) ON DELETE CASCADE,
  PRIMARY KEY (fact_id, ord)
) STRICT, WITHOUT ROWID;

CREATE INDEX candidate_target_uses ON fact_target_candidates(target_id, fact_id);

CREATE TABLE decl (
  fact_id INTEGER PRIMARY KEY,
  signature TEXT,
  span_start INTEGER,
  span_end INTEGER,
  import_source TEXT,
  import_name TEXT,
  import_type_only INTEGER CHECK (import_type_only IS NULL OR import_type_only = 1),
  CHECK ((import_source IS NULL) = (import_name IS NULL)),
  CHECK (import_type_only IS NULL OR import_source IS NOT NULL),
  FOREIGN KEY (fact_id) REFERENCES fact_data(id) ON DELETE CASCADE
) STRICT;
`;
