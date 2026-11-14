import type { OutEdge } from "../code-index/file-graph";
import { StorageValidationError } from "./errors";

type ImportRange = NonNullable<OutEdge["importRange"]>;

function parseJson(json: string, context: string): unknown {
  try {
    return JSON.parse(json);
  }

  catch (cause) {
    throw new StorageValidationError(`Invalid stored JSON: ${context}`, cause);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPosition(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function decodeImportRange(json: string, address: string): ImportRange {
  const context = `import_range ${address}`;
  const value = parseJson(json, context);

  if (
    !isRecord(value) ||
    !isPosition(value.line) ||
    !isPosition(value.column) ||
    !isPosition(value.endLine) ||
    !isPosition(value.endColumn) ||
    value.endLine < value.line ||
    (value.endLine === value.line && value.endColumn < value.column)
  ) {
    throw new StorageValidationError(`Invalid stored ${context}`);
  }

  return {
    line: value.line,
    column: value.column,
    endLine: value.endLine,
    endColumn: value.endColumn,
  };
}

export function decodeConfiguration(
  json: string,
  repo: string,
): Record<string, string | null> {
  const context = `repo_watch.configuration ${repo}`;
  const value = parseJson(json, context);

  if (!isConfiguration(value)) {
    throw new StorageValidationError(`Invalid stored ${context}`);
  }

  return value;
}

function isConfiguration(
  value: unknown,
): value is Record<string, string | null> {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (entry) => entry === null || typeof entry === "string",
    )
  );
}
