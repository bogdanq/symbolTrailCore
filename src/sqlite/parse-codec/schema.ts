import type { ParsedFile } from "../../code-index/run/parse/parse-pool.ts";

type ParsedMetadata = Omit<ParsedFile, "facts" | "scopes">;

export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function isParsedFile(value: unknown): value is ParsedFile {
  if (!record(value) || !record(value.draft)) return false;

  return (
    typeof value.id === "string" &&
    (value.contentHash === undefined ||
      typeof value.contentHash === "string") &&
    (value.affectsGlobalScope === undefined ||
      typeof value.affectsGlobalScope === "boolean") &&
    (value.references === undefined || isReferences(value.references)) &&
    Array.isArray(value.imports) &&
    Array.isArray(value.facts) &&
    record(value.draft.local) &&
    Array.isArray(value.draft.bindings) &&
    Array.isArray(value.draft.named) &&
    Array.isArray(value.draft.from) &&
    value.draft.from.every(
      (clause: unknown) =>
        record(clause) && validExportNamespace(clause.namespace),
    )
  );
}

function validExportNamespace(value: unknown): boolean {
  return (
    value === undefined ||
    (record(value) &&
      typeof value.name === "string" &&
      typeof value.line === "number" &&
      Number.isSafeInteger(value.line) &&
      value.line > 0)
  );
}

function isReferences(value: unknown): boolean {
  return (
    record(value) &&
    ["paths", "types", "imports", "relativeImports"].every(
      (key) =>
        Array.isArray(value[key]) &&
        value[key].every((item: unknown) => typeof item === "string"),
    )
  );
}

export function parsedMetadata(parsed: ParsedFile): ParsedMetadata {
  return {
    id: parsed.id,
    imports: parsed.imports,
    draft: parsed.draft,
    ...(parsed.references ? { references: parsed.references } : {}),
    ...(parsed.contentHash ? { contentHash: parsed.contentHash } : {}),
    ...(parsed.affectsGlobalScope !== undefined
      ? { affectsGlobalScope: parsed.affectsGlobalScope }
      : {}),
  };
}
