import {
  isObject,
  requiredString,
  requiredNullableNumber,
  requiredNumber,
} from "@/api/common/handlers";
import type { HeatRow } from "@/api/heat/types";

export function isHeatRow(value: unknown): value is HeatRow {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "id")) {
    return false;
  }

  if (!requiredNullableNumber(value, "lines")) {
    return false;
  }

  if (!requiredNumber(value, "shas")) {
    return false;
  }

  if (!requiredNullableNumber(value, "size")) {
    return false;
  }

  return true;
}
