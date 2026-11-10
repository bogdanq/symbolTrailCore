/** Общая адресная выборка фактов с ограничением числа параметров SQLite. */
import type { IndexDb } from "../open";
import { FACT_COLUMNS, FACT_JOINS, type FactSqlRow } from "./fact-row";
import { readStatement } from "./statement";

// Три поля адреса оставляют запас и при лимите SQLite в 999 параметров.
const FACT_BATCH_SIZE = 200;

type FactAddress =
  readonly [string, string] | readonly [string, string, string];

export function* factBatches(addresses: readonly FactAddress[]) {
  for (let start = 0; start < addresses.length; start += FACT_BATCH_SIZE) {
    const batch = addresses.slice(start, start + FACT_BATCH_SIZE);

    const values = batch
      .map((address) => `(${address.map(() => "?").join(", ")})`)
      .join(", ");

    yield { values, parameters: batch.flat() };
  }
}

export function* selectedFactRows(
  db: IndexDb,
  addresses: readonly FactAddress[],
  columns: string,
  where: string,
): Generator<FactSqlRow> {
  const unique = new Map<string, FactAddress>();

  for (const address of addresses) unique.set(JSON.stringify(address), address);

  for (const batch of factBatches([...unique.values()])) {
    const rows = readStatement(
      db,
      `WITH selected(${columns}) AS (VALUES ${batch.values})
       SELECT ${FACT_COLUMNS} FROM selected s CROSS JOIN fact f ${FACT_JOINS}
       WHERE ${where}
       ORDER BY f.id`,
    ).all(...batch.parameters) as FactSqlRow[];

    yield* rows;
  }
}
