/** Полная запись обновляет счётчики один раз на строку вместо каждого факта. */
import type { IndexDb } from "../open";
import { FACT_INSERT_REFCOUNTS_SQL } from "../schema/fact-refcounts.ts";

export type FactReferences = ReturnType<typeof deferFactReferences>;

/** Вызывается внутри транзакции полной записи: откат восстанавливает триггер. */
export function deferFactReferences(db: IndexDb) {
  const counts = new Map<number, { count: number; fact: number }>();
  let fact = 0;

  const update = db.prepare(
    "UPDATE fact_string SET refs = refs + ? WHERE id = ?",
  );

  db.exec("DROP TRIGGER fact_strings_ai");

  return {
    beginFact(): void {
      fact += 1;
    },
    record(id: number): void {
      const entry = counts.get(id);

      if (!entry) {
        counts.set(id, { count: 1, fact });
      }

      else if (entry.fact !== fact) {
        entry.count += 1;
        entry.fact = fact;
      }
    },
    finish(): void {
      for (const [id, entry] of counts) update.run(entry.count, id);

      db.exec(FACT_INSERT_REFCOUNTS_SQL);
    },
  };
}
