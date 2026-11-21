/** Общая адресная выборка фактов с ограничением числа параметров SQLite. */
import type { IndexDb } from "../open";
import type { FactFile } from "../types";
import { FACT_COLUMNS, FACT_JOINS, type FactSqlRow } from "./fact-row";
import { readStatement } from "./statement";

// Три поля адреса оставляют запас и при лимите SQLite в 999 параметров.
const FACT_BATCH_SIZE = 200;

type FactAddress =
  readonly [string, string] | readonly [string, string, string];

function uniqueAddresses(addresses: readonly FactAddress[]): FactAddress[] {
  const unique = new Map<string, FactAddress>();

  for (const address of addresses) unique.set(JSON.stringify(address), address);

  return [...unique.values()];
}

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
  for (const batch of factBatches(uniqueAddresses(addresses))) {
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

/** Файловый адрес сначала разрешается в ID, чтобы не сканировать факты репозитория. */
export function* selectedFileDeclarationRows(
  db: IndexDb,
  files: readonly FactFile[],
  condition = "",
): Generator<FactSqlRow> {
  const addresses = files.map(({ repo, file }): FactAddress => [repo, file]);

  for (const batch of factBatches(uniqueAddresses(addresses))) {
    const rows = readStatement(
      db,
      `WITH selected(repo, file) AS (VALUES ${batch.values})
       SELECT ${FACT_COLUMNS}
       FROM selected s
       JOIN fact_file ff ON ff.repo = s.repo AND ff.file = s.file
       CROSS JOIN fact_data hit INDEXED BY fact_file_line
         ON hit.repo = s.repo AND hit.file_id = ff.id AND hit.role = 'decl'
       JOIN fact f ON f.id = hit.id ${FACT_JOINS}
       WHERE f.role = 'decl' ${condition}
       ORDER BY f.id`,
    ).all(...batch.parameters) as FactSqlRow[];

    yield* rows;
  }
}
