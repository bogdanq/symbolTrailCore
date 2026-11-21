import {
  isObject,
  readKey,
  requiredString,
  isEdgeKind,
} from "../common/handlers";
import type { FileNameRow } from "./types";

export function isFileNameRow(value: unknown): value is FileNameRow {
  if (!isObject(value)) return false;

  const edgeId = readKey(value, "edgeId");
  const ord = readKey(value, "ord");

  return (
    typeof edgeId === "number" &&
    Number.isSafeInteger(edgeId) &&
    edgeId > 0 &&
    typeof ord === "number" &&
    Number.isSafeInteger(ord) &&
    ord >= 0 &&
    requiredString(value, "name") &&
    requiredString(value, "targetRepo") &&
    requiredString(value, "targetFile") &&
    isEdgeKind(readKey(value, "kind"))
  );
}
