/** Аргументы из сохранённого JSON проверяются до передачи потребителям факта. */
import { FactValidationError } from "../errors";
import type { FactSqlRow } from "./fact-row";

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => typeof item === "string")
  );
}

export function factArgumentsFromRow(
  row: Pick<FactSqlRow, "repo" | "file" | "symbol" | "args_json">,
): string[] | undefined {
  if (row.args_json == null) return undefined;

  const address = `${row.repo}/${row.file} (${row.symbol})`;
  let parsed: unknown;

  try {
    parsed = JSON.parse(row.args_json);
  }

  catch (cause) {
    throw new FactValidationError(
      `Invalid stored fact arguments: ${address}: invalid JSON`,
      cause,
    );
  }

  if (!isStringArray(parsed)) {
    throw new FactValidationError(
      `Invalid stored fact arguments: ${address}: expected a string array`,
    );
  }

  return parsed;
}
