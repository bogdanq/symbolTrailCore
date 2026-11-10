import type { ParsedFile } from "../../code-index/run/parse/parse-pool.ts";

export type ParsedMetadata = Omit<ParsedFile, "facts" | "scopes">;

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
    Array.isArray(value.imports) &&
    Array.isArray(value.facts) &&
    record(value.draft.local) &&
    Array.isArray(value.draft.bindings) &&
    Array.isArray(value.draft.named) &&
    Array.isArray(value.draft.from)
  );
}

export function parsedMetadata(parsed: ParsedFile): ParsedMetadata {
  return {
    id: parsed.id,
    imports: parsed.imports,
    draft: parsed.draft,
    ...(parsed.contentHash ? { contentHash: parsed.contentHash } : {}),
    ...(parsed.affectsGlobalScope !== undefined
      ? { affectsGlobalScope: parsed.affectsGlobalScope }
      : {}),
  };
}
