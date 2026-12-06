import {
  isObject,
  requiredString,
  readKey,
  isStringList,
  requiredNullableString,
  requiredNumber,
} from "@/api/common/handlers";
import { isSourceSlice } from "@/api/source/handlers";
import {
  SYMBOL_PLACE_ROLES,
  type SymbolCommit,
  type SymbolSimilar,
  type SymbolPlace,
  type SymbolPlacesPage,
} from "@/api/symbols/types";

export function isSymbolCommit(value: unknown): value is SymbolCommit {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "sha")) {
    return false;
  }

  if (!requiredString(value, "author")) {
    return false;
  }

  if (!requiredString(value, "at")) {
    return false;
  }

  if (!requiredString(value, "message")) {
    return false;
  }

  if (!isStringList(readKey(value, "issues"))) {
    return false;
  }

  if (!requiredNullableString(value, "nextCursor")) return false;

  return true;
}

export function isSymbolSimilar(value: unknown): value is SymbolSimilar {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredNumber(value, "id")) return false;

  if (!requiredString(value, "file")) {
    return false;
  }

  if (!requiredNullableString(value, "symbol")) {
    return false;
  }

  if (!requiredString(value, "name")) {
    return false;
  }

  if (!requiredNumber(value, "line")) {
    return false;
  }

  if (!requiredNumber(value, "score")) {
    return false;
  }

  return true;
}

export function isSymbolPlace(value: unknown): value is SymbolPlace {
  if (!isObject(value)) {
    return false;
  }

  if (!["id", "position", "nth"].every((key) => requiredNumber(value, key)))
    return false;

  const column = readKey(value, "column");
  const viaType = readKey(value, "viaType");

  if (
    column !== undefined &&
    (typeof column !== "number" || !Number.isSafeInteger(column) || column < 1)
  ) {
    return false;
  }

  if (viaType !== undefined && typeof viaType !== "boolean") return false;

  if (!requiredNullableString(value, "sourceError")) return false;

  const source = readKey(value, "source");

  if (source !== null && !isSourceSlice(source)) return false;

  if (!requiredString(value, "repo")) {
    return false;
  }

  if (!requiredString(value, "file")) {
    return false;
  }

  if (!requiredNumber(value, "line")) {
    return false;
  }

  if (!requiredString(value, "name")) {
    return false;
  }

  const role = readKey(value, "role");

  if (!SYMBOL_PLACE_ROLES.some((candidate) => role === candidate)) {
    return false;
  }

  if (!isStringList(readKey(value, "args"))) {
    return false;
  }

  return true;
}

export function isSymbolPlaceRoleCounts(
  value: unknown,
): value is SymbolPlacesPage["roleCounts"] {
  if (!isObject(value)) return false;

  return SYMBOL_PLACE_ROLES.every((role) => {
    const count = readKey(value, role);

    return (
      typeof count === "number" && Number.isSafeInteger(count) && count >= 0
    );
  });
}
