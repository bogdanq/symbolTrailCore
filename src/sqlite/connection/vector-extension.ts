/** Необязательное расширение SQLite; отсутствие пакета не мешает индексации. */
import { createRequire } from "node:module";
import type { IndexDb } from "../open";

// @ts-ignore — файл исполняется как ESM через tsx.
const require = createRequire(import.meta.url);
const enabled = new WeakSet<IndexDb>();
let warned = false;

export function loadSqliteVec(db: IndexDb): void {
  try {
    const extension = require("sqlite-vec") as { load(db: IndexDb): void };
    extension.load(db);
    enabled.add(db);
  }

  catch (error) {
    if (warned) return;

    warned = true;

    const reason =
      error instanceof Error
        ? (error.message.split("\n")[0] ?? error.name)
        : String(error);

    console.warn(
      `sqlite-vec недоступен: индексирование продолжится без векторного поиска. ${reason}`,
    );
  }
}

export function vectorExtensionLoaded(db: IndexDb): boolean {
  return enabled.has(db);
}
