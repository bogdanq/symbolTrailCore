/** Открытие соединений index.sqlite с освобождением handle при ошибке настройки. */
import * as fs from "fs";
import * as path from "path";
import Database from "better-sqlite3";
import { applySchema } from "./schema";
import { applyConnectionPragmas } from "./connection/pragmas.ts";
import { rememberPath, forgetRepo } from "./connection/repo-cache.ts";
import { loadSqliteVec } from "./connection/vector-extension.ts";
import { prepareVectorStorage } from "./schema/vectors.ts";

/** Синхронный handle better-sqlite3 с необязательным расширением sqlite-vec. */
export type IndexDb = Database.Database;

/** Нет основного файла — пустой или чужой `-wal`/`-shm` дают SQLITE_IOERR_SHORT_READ. */
function dropSidecarsIfMissing(filePath: string): void {
  if (fs.existsSync(filePath)) return;

  fs.rmSync(`${filePath}-wal`, { force: true });
  fs.rmSync(`${filePath}-shm`, { force: true });
}

function initializeConnection(
  db: IndexDb,
  filePath: string,
  writable: boolean,
): IndexDb {
  try {
    loadSqliteVec(db);
    applyConnectionPragmas(db, writable);
    let restored: string[] = [];

    if (writable) {
      applySchema(db);
      restored = prepareVectorStorage(db);
    }

    rememberPath(db, filePath);

    for (const repo of restored) forgetRepo(db, repo);

    return db;
  }

  catch (cause) {
    db.close();

    throw cause;
  }
}

/** Создаёт новую базу или открывает текущую схему. */
export function openIndex(filePath: string): IndexDb {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  dropSidecarsIfMissing(filePath);

  return initializeConnection(
    new Database(filePath),
    filePath,
    true,
  );
}

/** Без миграции. Версию сверяет вызывающий. readonly + файл должен существовать. */
export function openIndexRead(filePath: string): IndexDb {
  const resolved = path.resolve(filePath);

  if (!fs.existsSync(resolved)) {
    throw new Error(`unable to open database file: ${resolved}`);
  }

  return initializeConnection(
    new Database(resolved, { readonly: true, fileMustExist: true }),
    resolved,
    false,
  );
}
