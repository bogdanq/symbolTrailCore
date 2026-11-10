import type { ChainRow } from "@/api/chain/types";
import {
  readKey,
  isObject,
  requiredString,
  requiredNumber,
  requiredNullableString,
  requiredNullableNumber,
  optionalString,
  optionalNumber,
} from "@/api/common/handlers";
import type { Fact } from "../../../../../src/code-index/fact-graph/index.ts";

function isChainRole(
  value: unknown,
): value is "decl" | "call" | "ref" | "type" {
  return (
    value === "decl" || value === "call" || value === "ref" || value === "type"
  );
}

function isDeclKind(value: unknown): value is NonNullable<Fact["declKind"]> {
  return (
    value === "function" ||
    value === "class" ||
    value === "method" ||
    value === "variable" ||
    value === "parameter" ||
    value === "type" ||
    value === "type-parameter" ||
    value === "object"
  );
}

function optionalDeclKind(value: object): boolean {
  if (!Object.hasOwn(value, "declKind")) {
    return true;
  }

  return isDeclKind(readKey(value, "declKind"));
}

function optionalAccess(value: object): boolean {
  if (!Object.hasOwn(value, "access")) {
    return true;
  }

  const raw = readKey(value, "access");

  return raw === "read" || raw === "write";
}

export function isChainRow(value: unknown): value is ChainRow {
  if (!isObject(value)) {
    return false;
  }

  if (!isChainRole(readKey(value, "role"))) {
    return false;
  }

  if (!requiredString(value, "name")) {
    return false;
  }

  if (!requiredString(value, "symbol")) {
    return false;
  }

  if (!requiredNumber(value, "line")) {
    return false;
  }

  if (!requiredString(value, "file")) {
    return false;
  }

  if (!requiredString(value, "repo")) {
    return false;
  }

  if (!requiredNullableString(value, "originFile")) {
    return false;
  }

  if (!requiredNullableString(value, "originSymbol")) {
    return false;
  }

  if (!requiredNullableString(value, "originRepo")) {
    return false;
  }

  if (!requiredNullableNumber(value, "lineStart")) {
    return false;
  }

  if (!requiredNullableNumber(value, "lineEnd")) {
    return false;
  }

  if (!optionalAccess(value)) {
    return false;
  }

  if (!optionalString(value, "signature")) {
    return false;
  }

  if (!optionalNumber(value, "span_start")) {
    return false;
  }

  if (!optionalNumber(value, "span_end")) {
    return false;
  }

  if (!optionalDeclKind(value)) {
    return false;
  }

  if (!optionalString(value, "parent")) {
    return false;
  }

  if (!optionalString(value, "snippet")) {
    return false;
  }

  return true;
}
