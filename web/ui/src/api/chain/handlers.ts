import {
  isChainAccess,
  isChainRole,
  isDeclKind,
  type ChainRow,
} from "@/api/chain/types";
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

  return isChainAccess(readKey(value, "access"));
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

  if (
    !optionalNumber(value, "name_start") ||
    !optionalNumber(value, "call_start")
  ) {
    return false;
  }

  if (!optionalDeclKind(value)) {
    return false;
  }

  if (!optionalString(value, "parent")) {
    return false;
  }

  if (
    !optionalString(value, "initializedBy") ||
    !optionalString(value, "resultBinding")
  )
    return false;

  if (!optionalString(value, "snippet")) {
    return false;
  }

  return true;
}
