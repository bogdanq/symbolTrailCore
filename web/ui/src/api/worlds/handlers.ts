import { isApiError } from "@/api/common/errors";
import {
  isObject,
  requiredString,
  requiredNumber,
  requiredNullableNumber,
  requiredNullableString,
  readKey,
} from "@/api/common/handlers";
import type {
  WorldCatalogRow,
  WorldSummary,
  RepoCount,
} from "@/api/worlds/types";

export function isWorldSummary(value: unknown): value is WorldSummary {
  return (
    isObject(value) &&
    ["total", "repositories", "inside", "cross"].every((key) =>
      requiredNumber(value, key),
    )
  );
}

export function isRepoCount(value: unknown): value is RepoCount {
  return (
    isObject(value) &&
    requiredString(value, "repo") &&
    requiredNumber(value, "count")
  );
}

export function isWorldCatalogRow(value: unknown): value is WorldCatalogRow {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "name")) {
    return false;
  }

  if (!requiredString(value, "dbPath")) {
    return false;
  }

  if (!requiredNullableNumber(value, "bytes")) {
    return false;
  }

  if (!requiredNullableString(value, "at")) {
    return false;
  }

  if (!requiredNullableNumber(value, "repoCount")) {
    return false;
  }

  if (!requiredNullableNumber(value, "fileCount")) {
    return false;
  }

  if (!Object.hasOwn(value, "error")) {
    return false;
  }

  const error = readKey(value, "error");

  if (error === null) {
    return true;
  }

  return isApiError(error);
}
