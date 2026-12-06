/** Имя индекса и файл `.SymbolTrail/db/<root>/index.sqlite`. Один сегмент пути. */
import * as path from "path";
import { indexHome } from "../index-home.ts";

const WORLD_NAME = /^[A-Za-z0-9._-]+$/;

/** Тот же алфавит, что у имени снимка. Пустая строка становится `root`. */
export function sanitizeWorldName(raw: string): string {
  const name = raw.replace(/[^A-Za-z0-9._-]/g, "-");

  return name || "root";
}

export function assertWorldName(world: string): void {
  if (world === "." || world === ".." || !WORLD_NAME.test(world)) {
    throw new Error(`index db: bad world name ${world}`);
  }
}

function worldDb(world: string): string {
  assertWorldName(world);

  return path.join(
    "db",
    world,
    "index.sqlite",
  );
}

export function indexDbRelative(world: string): string {
  return path.join(".SymbolTrail", worldDb(world));
}

export function indexDbPath(
  world: string,
  cwd?: string,
  dataDir?: string,
): string {
  return path.join(indexHome(cwd, dataDir), worldDb(world));
}

export function missingDbError(dbPath: string): string {
  return `Нет ${dbPath} — соберите граф`;
}

export function schemaMismatchError(dbPath: string): string {
  return `Схема ${dbPath} не совпадает — запустите filegraph`;
}
