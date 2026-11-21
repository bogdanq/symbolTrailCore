import type { ParsedFile } from "../../code-index/run/parse/parse-pool.ts";
import { isExportDraft, isImport } from "./metadata.ts";
import { isFact, isScopes } from "./syntax.ts";
import { isStrings, record } from "./values.ts";

export { record } from "./values.ts";

type ParsedMetadata = Omit<ParsedFile, "facts" | "scopes">;

export function isParsedFile(value: unknown): value is ParsedFile {
  if (!record(value)) return false;

  return (
    typeof value.id === "string" &&
    (value.contentHash === undefined ||
      typeof value.contentHash === "string") &&
    (value.affectsGlobalScope === undefined ||
      typeof value.affectsGlobalScope === "boolean") &&
    (value.references === undefined || isReferences(value.references)) &&
    Array.isArray(value.imports) &&
    value.imports.every(isImport) &&
    Array.isArray(value.facts) &&
    value.facts.every(isFact) &&
    isExportDraft(value.draft) &&
    (value.scopes === undefined || isScopes(value.scopes))
  );
}

function isReferences(value: unknown): boolean {
  return (
    record(value) &&
    ["paths", "types", "imports", "relativeImports"].every((key) =>
      isStrings(value[key]),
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
