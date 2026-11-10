/** Словари живут только в одной записи: откат не оставляет в памяти несуществующих id. */
import type { Statement } from "better-sqlite3";
import type { IndexDb } from "../open";

interface DictionaryIdRow {
  id: number;
}

interface FactDictionary {
  string(value: string | undefined): number | null;
  file(repo: string, value: string): number;
}

function internId(
  insert: Statement<string[]>,
  select: Statement<string[], DictionaryIdRow>,
  ...key: string[]
): number {
  const inserted = insert.run(...key);

  if (inserted.changes) return Number(inserted.lastInsertRowid);

  const existing = select.get(...key);

  if (!existing) {
    throw new Error("Не найдена существующая запись адресного словаря");
  }

  return existing.id;
}

/** Вызывается после всей записи: её локальный кэш больше не используется. */
export function pruneFactStrings(db: IndexDb): void {
  db.prepare(
    "DELETE FROM fact_string INDEXED BY fact_string_unused WHERE refs = 0",
  ).run();
}

export function createFactDictionary(
  db: IndexDb,
  recordReference?: (id: number) => void,
): FactDictionary {
  const insertString = db.prepare<string[]>(
    "INSERT INTO fact_string(value) VALUES (?) ON CONFLICT(value) DO NOTHING",
  );

  const selectString = db.prepare<string[], DictionaryIdRow>(
    "SELECT id FROM fact_string WHERE value = ?",
  );

  const insertFile = db.prepare<string[]>(
    "INSERT INTO fact_file(repo, file) VALUES (?, ?) ON CONFLICT(repo, file) DO NOTHING",
  );

  const selectFile = db.prepare<string[], DictionaryIdRow>(
    "SELECT id FROM fact_file WHERE repo = ? AND file = ?",
  );

  const strings = new Map<string, number>();
  const files = new Map<string, Map<string, number>>();

  const string = (value: string | undefined): number | null => {
    if (value === undefined) return null;

    const cached = strings.get(value);

    if (cached !== undefined) {
      recordReference?.(cached);

      return cached;
    }

    const id = internId(
      insertString,
      selectString,
      value,
    );

    strings.set(value, id);
    recordReference?.(id);

    return id;
  };

  const file = (repo: string, value: string): number => {
    const byPath = files.get(repo) ?? new Map<string, number>();
    const cached = byPath.get(value);

    if (cached !== undefined) return cached;

    const id = internId(
      insertFile,
      selectFile,
      repo,
      value,
    );

    byPath.set(value, id);
    files.set(repo, byPath);

    return id;
  };

  return { string, file };
}
