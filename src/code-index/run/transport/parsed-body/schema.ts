/** Схема транспортного архива не зависит от состояния кэша и жизненного цикла заданий. */
import type { Fact } from "../../../fact-graph/model/types.ts";
import type { BindingScopes } from "../../../lang/javascript/binding-scopes.ts";
import { isPackedFacts, type PackedFacts } from "../packed-facts.ts";

export type ParsedBody = { facts: Fact[]; scopes?: BindingScopes };

export const ARCHIVE_VERSION = 1;

type BodyArchive = {
  version: typeof ARCHIVE_VERSION;
  facts: PackedFacts;
  scopes?: BindingScopes;
  scopesBytes?: number;
};

function isScopes(value: unknown): value is BindingScopes | undefined {
  if (value === undefined) return true;

  if (!value || typeof value !== "object") return false;

  const scopes = value as Record<string, unknown>;

  return (
    Array.isArray(scopes.valueTypes) &&
    scopes.valueTypes.every((position: unknown) =>
      Number.isSafeInteger(position),
    ) &&
    Array.isArray(scopes.bindings) &&
    scopes.bindings.every(isBinding)
  );
}

function isBinding(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;

  const range = value as Record<string, unknown>;

  return (
    typeof range.name === "string" &&
    Number.isSafeInteger(range.start) &&
    Number.isSafeInteger(range.end) &&
    (range.space === "value" ||
      range.space === "type" ||
      range.space === "both") &&
    (range.symbol === undefined || typeof range.symbol === "string") &&
    (range.initializerCall === undefined ||
      (typeof range.initializerCall === "number" &&
        Number.isSafeInteger(range.initializerCall) &&
        range.initializerCall >= 0))
  );
}

export function isBodyArchive(value: unknown): value is BodyArchive {
  if (!value || typeof value !== "object") return false;

  const body = value as Record<string, unknown>;

  return (
    body.version === ARCHIVE_VERSION &&
    isPackedFacts(body.facts) &&
    isScopes(body.scopes) &&
    (body.scopesBytes === undefined ||
      (typeof body.scopesBytes === "number" &&
        Number.isSafeInteger(body.scopesBytes) &&
        body.scopesBytes >= 0))
  );
}
