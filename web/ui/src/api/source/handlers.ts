import {
  isObject,
  requiredString,
  requiredNumber,
  optionalNumber,
} from "@/api/common/handlers";
import type { SourceSlice } from "@/api/source/types";

export function isSourceSlice(value: unknown): value is SourceSlice {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "absPath")) {
    return false;
  }

  if (!requiredString(value, "text")) {
    return false;
  }

  if (!requiredNumber(value, "startLine")) {
    return false;
  }

  if (!optionalNumber(value, "endLine") || !optionalNumber(value, "totalLines"))
    return false;

  if (
    "nextStart" in value &&
    value.nextStart !== null &&
    typeof value.nextStart !== "number"
  )
    return false;

  return true;
}
