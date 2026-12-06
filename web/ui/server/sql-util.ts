import path from "node:path";
import { fileURLToPath } from "node:url";
import type { EdgeKind } from "../../../src/code-index/file-graph/types.ts";
import { missingDbError } from "../../../src/sqlite/db-path.ts";
import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { ApiError } from "../src/api/common/types.ts";

/** web/ui/server → три уровня вверх, не cwd Vite (web/ui). */
export const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
);

export type SqlInt = number | bigint | null;

export function graphUsage(alias: "f" | "c"): string {
  return `(${alias}.role IN ('call', 'type')
    OR (${alias}.role = 'ref' AND ${alias}.access = 'read'))`;
}

export function readFactStrings(
  db: IndexDb,
  ids: ReadonlySet<number>,
): Map<number, string> {
  if (ids.size === 0) return new Map();

  const rows = db
    .prepare<[string], { id: number; value: string }>(
      "SELECT id, value FROM fact_string WHERE id IN (SELECT value FROM json_each(?))",
    )
    .all(JSON.stringify([...ids]));

  return new Map(rows.map(({ id, value }) => [id, value]));
}

export function registerSearchLower(db: IndexDb): void {
  db.function(
    "search_lower",
    { deterministic: true },
    (value: unknown) => (typeof value === "string" ? value.toLowerCase() : ""),
  );
}

export type NotFound = {
  message: string;
};

export class SliceNotFound extends Error {
  constructor() {
    super("не найдено");
    this.name = "SliceNotFound";
  }
}

export function asKind(value: string): EdgeKind | undefined {
  if (value === "import" || value === "reexport") {
    return value;
  }

  return undefined;
}

export function asInt(value: SqlInt): number {
  if (typeof value === "bigint") {
    return Number(value);
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  return 0;
}

export function intOrNull(value: SqlInt): number | null {
  if (value == null) {
    return null;
  }

  return asInt(value);
}

export function errorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null || !("code" in err)) {
    return undefined;
  }

  if (typeof err.code !== "string") {
    return undefined;
  }

  return err.code;
}

export function ioError(err: unknown): ApiError {
  const code = errorCode(err);

  if (!code) {
    return { code: "ioError", message: "Сбой ввода-вывода" };
  }

  return { code: "ioError", message: `Сбой ввода-вывода (${code})` };
}

export function failureOf(err: unknown, dbPath: string): ApiError | NotFound {
  if (err instanceof SliceNotFound) {
    return { message: "не найдено" };
  }

  if (
    err instanceof Error &&
    err.message.startsWith("unable to open database file:")
  ) {
    return { code: "missingDb", message: missingDbError(dbPath) };
  }

  return ioError(err);
}

export function closeQuiet(db: IndexDb | undefined): void {
  if (!db) {
    return;
  }

  try {
    db.close();
  }

  catch {
    return;
  }
}
