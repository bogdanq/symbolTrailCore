/** Общий размер пакета ограничивает память декодирования фактов и кандидатов. */
import type { FactSqlRow } from "./fact-row";

const FACT_DECODE_BATCH_SIZE = 1024;

export function* factRowBatches(rows: Iterable<FactSqlRow>) {
  let batch: FactSqlRow[] = [];

  for (const row of rows) {
    batch.push(row);

    if (batch.length < FACT_DECODE_BATCH_SIZE) continue;

    yield batch;
    batch = [];
  }

  if (batch.length > 0) yield batch;
}
