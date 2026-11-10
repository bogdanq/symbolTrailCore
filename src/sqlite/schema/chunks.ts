/** Фрагменты исходников и журнал векторов. */
export const CHUNK_SCHEMA_SQL = `
CREATE TABLE chunk (
  id INTEGER PRIMARY KEY,
  repo TEXT NOT NULL,
  file TEXT NOT NULL,
  symbol TEXT,
  line INTEGER NOT NULL,
  span_start INTEGER NOT NULL,
  span_end INTEGER NOT NULL,
  text TEXT NOT NULL,
  FOREIGN KEY (repo, file) REFERENCES file(repo, id) ON DELETE CASCADE
) STRICT;

CREATE UNIQUE INDEX chunk_symbol_uq ON chunk(repo, file, symbol) WHERE symbol IS NOT NULL;
CREATE UNIQUE INDEX chunk_file_uq ON chunk(repo, file) WHERE symbol IS NULL;
CREATE INDEX chunk_repo_file ON chunk(repo, file);
CREATE INDEX chunk_repo_file_symbol ON chunk(repo, file, symbol);

CREATE TABLE chunk_vec_pending (
  chunk_id INTEGER PRIMARY KEY,
  embedding BLOB,
  repo TEXT NOT NULL
) STRICT;

CREATE TRIGGER chunk_ad_vec AFTER DELETE ON chunk BEGIN
  INSERT OR REPLACE INTO chunk_vec_pending(chunk_id, embedding, repo)
  VALUES (OLD.id, NULL, OLD.repo);
END;

`;
