/** Счётчики строк учитывают факт один раз при повторении ID в разных полях. */
import { FACT_STRING_COLUMNS } from "./fact-tables.ts";

const newStringIds = FACT_STRING_COLUMNS.map(
  (column) => `NEW.${column}_id`,
).join(", ");

const oldStringIds = FACT_STRING_COLUMNS.map(
  (column) => `OLD.${column}_id`,
).join(", ");

const changedStringIds = FACT_STRING_COLUMNS.map(
  (column) => `NEW.${column}_id IS NOT OLD.${column}_id`,
).join(" OR ");

export const FACT_INSERT_REFCOUNTS_SQL = `
CREATE TRIGGER fact_strings_ai AFTER INSERT ON fact_data BEGIN
  UPDATE fact_string SET refs = refs + 1 WHERE id IN (${newStringIds});
END;
`;

export const FACT_REFCOUNTS_SQL = `
${FACT_INSERT_REFCOUNTS_SQL}
CREATE TRIGGER fact_strings_ad AFTER DELETE ON fact_data BEGIN
  UPDATE fact_string SET refs = refs - 1 WHERE id IN (${oldStringIds});
END;

CREATE TRIGGER fact_strings_au
AFTER UPDATE OF ${FACT_STRING_COLUMNS.map((column) => `${column}_id`).join(", ")} ON fact_data
WHEN ${changedStringIds} BEGIN
  UPDATE fact_string SET refs = refs - 1 WHERE id IN (${oldStringIds});
  UPDATE fact_string SET refs = refs + 1 WHERE id IN (${newStringIds});
END;
`;
