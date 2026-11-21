import {
  isObject,
  readKey,
  requiredString,
  requiredNumber,
} from "@/api/common/handlers";
import type { FileEdgeRow, FileEdgeName } from "./types";
import { isEdgeKind } from "../common/handlers";

export function isFileEdgeRow(value: unknown): value is FileEdgeRow {
  if (!isObject(value)) return false;

  if (
    !wholeNumber(readKey(value, "id"), 1) ||
    !wholeNumber(readKey(value, "namesTotal"), 0) ||
    !(
      readKey(value, "namesCursor") === null ||
      typeof readKey(value, "namesCursor") === "string"
    ) ||
    !requiredString(value, "fromRepo") ||
    !requiredString(value, "fromFile") ||
    !requiredString(value, "toRepo") ||
    !requiredString(value, "toFile") ||
    !isEdgeKind(readKey(value, "kind")) ||
    !nullableLine(readKey(value, "line"))
  ) {
    return false;
  }

  const names = readKey(value, "names");

  return Array.isArray(names) && names.every(isFileEdgeName);
}

function wholeNumber(value: unknown, minimum: number): boolean {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= minimum
  );
}

function nullableLine(value: unknown): boolean {
  return (
    value === null ||
    (typeof value === "number" && Number.isSafeInteger(value) && value > 0)
  );
}

export function isFileEdgeName(value: unknown): value is FileEdgeName {
  if (
    !isObject(value) ||
    !requiredString(value, "name") ||
    !wholeNumber(readKey(value, "ord"), 0) ||
    !nullableLine(readKey(value, "line"))
  ) {
    return false;
  }

  const site = readKey(value, "declaration");

  return (
    site === null ||
    (isObject(site) &&
      requiredString(site, "file") &&
      requiredNumber(site, "line"))
  );
}
