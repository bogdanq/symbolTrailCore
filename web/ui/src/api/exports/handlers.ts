import { isObject, readKey, requiredString } from "../common/handlers";
import type { FileExport, ExportRef, ExportRefRole } from "./types";

function isLine(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isRole(value: unknown): value is ExportRefRole {
  return (
    value === "call" ||
    value === "read" ||
    value === "write" ||
    value === "type" ||
    value === "import"
  );
}

export function isFileExport(value: unknown): value is FileExport {
  return (
    isObject(value) &&
    requiredString(value, "name") &&
    requiredString(value, "file") &&
    isLine(readKey(value, "line"))
  );
}

export function isExportRef(value: unknown): value is ExportRef {
  return (
    isObject(value) &&
    requiredString(value, "repo") &&
    requiredString(value, "file") &&
    isLine(readKey(value, "line")) &&
    isRole(readKey(value, "role"))
  );
}
