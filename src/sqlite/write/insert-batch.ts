/** Ограниченный пакет VALUES укладывается в 999 параметров SQLite. */
import type { Statement } from "better-sqlite3";
import type { IndexDb } from "../open";

export const INSERT_BATCH_ROWS = 24;

type InsertValue = string | number | bigint | null;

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

      if (count === limit) flush();
    },
    flush,
  };
}
