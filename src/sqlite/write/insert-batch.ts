/** Пакеты VALUES учитывают число колонок и лимит параметров сборки SQLite. */
import type { Statement } from "better-sqlite3";
import type { IndexDb } from "../open";

export const INSERT_BATCH_ROWS = 128;

const FALLBACK_VARIABLE_LIMIT = 999;
const variableLimits = new WeakMap<IndexDb, number>();

type InsertValue = string | number | bigint | null;

function variableLimit(db: IndexDb): number {
  const cached = variableLimits.get(db);

  if (cached !== undefined) return cached;

  const option = db
    .prepare<[], { compile_options: string }>(
      "SELECT compile_options FROM pragma_compile_options WHERE compile_options LIKE 'MAX_VARIABLE_NUMBER=%'",
    )
    .get()?.compile_options;

  const configured = Number(option?.split("=")[1]);

  const limit =
    Number.isSafeInteger(configured) && configured > 0
      ? configured
      : FALLBACK_VARIABLE_LIMIT;

  variableLimits.set(db, limit);

  return limit;
}

export function createInsertBatch(
  db: IndexDb,
  table: string,
  columns: readonly string[],
  onInsert?: (lastId: bigint, count: number) => void,
  limit = INSERT_BATCH_ROWS,
) {
  const statements = new Map<number, Statement<[InsertValue[]]>>();
  const values: InsertValue[] = [];
  const tuple = `(${columns.map(() => "?").join(", ")})`;

  const batchRows = Math.max(
    1,
    Math.min(limit, Math.floor(variableLimit(db) / columns.length)),
  );

  let count = 0;

  const flush = (): void => {
    if (count === 0) return;

    let statement = statements.get(count);

    if (!statement) {
      statement = db
        .prepare<[InsertValue[]]>(
          `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${Array(count).fill(tuple).join(", ")}`,
        )
        .safeIntegers();

      statements.set(count, statement);
    }

    const result = statement.run(values);
    onInsert?.(BigInt(result.lastInsertRowid), count);
    values.length = 0;
    count = 0;
  };

  return {
    add(row: readonly InsertValue[]): void {
      values.push(...row);
      count += 1;

      if (count === batchRows) flush();
    },
    flush,
  };
}
