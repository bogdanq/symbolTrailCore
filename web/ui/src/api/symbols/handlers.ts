import { readItem, readPage } from "@/api/common/pages";
import { isChainRole } from "@/api/chain/types";
import {
  isObject,
  optionalString,
  requiredString,
  readKey,
  isStringList,
  requiredBoolean,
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

function isResultRole(role: unknown) {
  return role === "call" || role === "ref";
}

export function isSymbolPlace(value: unknown): value is SymbolPlace {
  if (!isObject(value)) {
    return false;
  }

  if (
    !["id", "position", "nth", "line"].every((key) =>
      requiredNumber(value, key),
    )
  )
    return false;

  const role = readKey(value, "role");
  const column = readKey(value, "column");
  const viaType = readKey(value, "viaType");
  const resultUsage = readKey(value, "resultUsage");
  const candidates = readKey(value, "candidates");

  if (
    column !== undefined &&
    (typeof column !== "number" || !Number.isSafeInteger(column) || column < 1)
  ) {
    return false;
  }

  if (!isChainRole(role) || (resultUsage === true && !isResultRole(role)))
    return false;

  if (viaType !== undefined && typeof viaType !== "boolean") return false;

  if (resultUsage !== undefined && typeof resultUsage !== "boolean")
    return false;

  if (!optionalString(value, "via") || !optionalString(value, "jsxAttr"))
    return false;

  if (
    candidates !== undefined &&
    (!isObject(candidates) ||
      !isStringList(readKey(candidates, "names")) ||
      !requiredBoolean(candidates, "complete"))
  ) {
    return false;
  }

  if (!requiredNullableString(value, "sourceError")) return false;

  const source = readKey(value, "source");

  if (source !== null && !isSourceSlice(source)) return false;

  return (
    requiredString(value, "repo") &&
    requiredString(value, "file") &&
    requiredString(value, "name") &&
    isStringList(readKey(value, "args"))
  );
}

export function isPlaceCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isSymbolPlaceRoleCounts(
  value: unknown,
): value is SymbolPlacesPage["roleCounts"] {
  if (!isObject(value)) return false;

  return SYMBOL_PLACE_ROLES.every((role) => isPlaceCount(readKey(value, role)));
}

export function readSymbolPlacesPage(body: unknown): SymbolPlacesPage {
  const parsed = readPage(body, isSymbolPlace);

  const roleCounts = readItem(
    readKey(parsed, "roleCounts"),
    isSymbolPlaceRoleCounts,
  );

  const possibleTotal = readItem(
    readKey(parsed, "possibleTotal"),
    isPlaceCount,
  );

  const results = readKey(parsed, "resultCounts");

  const resultCounts =
    results === undefined
      ? undefined
      : readItem(results, isSymbolPlaceRoleCounts);

  if (resultCounts) {
    for (const role of SYMBOL_PLACE_ROLES) {
      const count = resultCounts[role];

      if (count > roleCounts[role] || (count > 0 && !isResultRole(role)))
        throw new Error("срез не разобран");
    }
  }

  return { ...parsed, roleCounts, resultCounts, possibleTotal };
}
