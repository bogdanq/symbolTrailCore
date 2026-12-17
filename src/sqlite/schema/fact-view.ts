/** Текстовое представление сохраняет контракт чтения при числовом хранении. */
import { FACT_STRING_COLUMNS } from "./fact-tables.ts";

const FACT_COLUMNS = [
  "id",
  "repo",
  "file",
  "line",
  "role",
  "name",
  "symbol",
  "decl_kind",
  "in_function",
  "in_class",
  "parent",
  "origin_file",
  "origin_symbol",
  "origin_repo",
  "origin_home",
  "likely",
  "object",
  "is_new",
  "guard",
  "access",
  "jsx_attr",
  "overrides",
  "args_json",
  "lib_id",
  "name_start",
  "name_end",
  "reference_kind",
  "call_start",
  "call_end",
  "origin_source",
  "origin_target",
  "binding_file",
  "binding_symbol",
  "binding_repo",
  "initialized_by",
  "initialized_by_repo",
  "candidates_reason",
  "candidates_complete",
] as const;

const strings = new Set<string>(FACT_STRING_COLUMNS);

const viewColumns = FACT_COLUMNS.map((column) => {
  if (column === "file") return "ff.file AS file";

  if (strings.has(column)) return `s_${column}.value AS ${column}`;

  return `f.${column}`;
});

const viewJoins = FACT_STRING_COLUMNS.map(
  (column) =>
    `${column === "symbol" ? "JOIN" : "LEFT JOIN"} fact_string s_${column}
      ON s_${column}.id = f.${column}_id`,
);

export const FACT_VIEW_SQL = `
CREATE VIEW fact AS
SELECT ${viewColumns.join(", ")},
  f.file_id,
  ${FACT_STRING_COLUMNS.map((column) => `f.${column}_id`).join(", ")}
FROM fact_data f
JOIN fact_file ff ON ff.repo = f.repo AND ff.id = f.file_id
${viewJoins.join("\n")};
`;
