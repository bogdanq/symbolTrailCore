import {
  isObject,
  requiredString,
  requiredNullableNumber,
  readKey,
  requiredNumber,
} from "@/api/common/handlers";
import type { FileTableRow, FileHead } from "@/api/files/types";

export function isFileTableRow(value: unknown): value is FileTableRow {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "repo")) {
    return false;
  }

  if (!requiredString(value, "id")) {
    return false;
  }

  if (!requiredNumber(value, "inCount")) {
    return false;
  }

  if (!requiredNumber(value, "outCount")) {
    return false;
  }

  if (!requiredNumber(value, "prod")) {
    return false;
  }

  if (!requiredNumber(value, "test")) {
    return false;
  }

  if (!optionalTestTag(value)) {
    return false;
  }

  return true;
}

export function isFileHead(value: unknown): value is FileHead {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "id")) {
    return false;
  }

  if (!requiredString(value, "absPath")) {
    return false;
  }

  if (!requiredString(value, "repo")) {
    return false;
  }

  if (!requiredNullableNumber(value, "size")) {
    return false;
  }

  if (!optionalTestTag(value)) {
    return false;
  }

  return true;
}

function optionalTestTag(value: object): boolean {
  if (!Object.hasOwn(value, "tag")) {
    return true;
  }

  return readKey(value, "tag") === "test";
}
