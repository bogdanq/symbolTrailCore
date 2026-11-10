import {
  isObject,
  requiredString,
  readKey,
  requiredNumber,
  requiredNullableString,
  optionalString,
  optionalList,
  isEdgeKind,
} from "@/api/common/handlers";
import type { RepoSlice, RepoTableRow } from "@/api/repos/types";
import type { RepoEdge } from "../../../../../src/code-index/file-graph/types.ts";

function isRepoEdge(value: unknown): value is RepoEdge {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "to")) {
    return false;
  }

  if (!isEdgeKind(readKey(value, "kind"))) {
    return false;
  }

  if (!requiredNumber(value, "n")) {
    return false;
  }

  return true;
}

export function isRepoSlice(value: unknown): value is RepoSlice {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "name")) {
    return false;
  }

  if (!requiredString(value, "root")) {
    return false;
  }

  if (!requiredString(value, "at")) {
    return false;
  }

  if (!requiredNullableString(value, "headSha")) {
    return false;
  }

  if (!requiredNumber(value, "files")) {
    return false;
  }

  if (!requiredNumber(value, "bytes")) {
    return false;
  }

  if (!requiredNumber(value, "shaCount")) {
    return false;
  }

  if (!optionalString(value, "pkg")) {
    return false;
  }

  if (
    !optionalList(
      value,
      "out",
      isRepoEdge,
    )
  ) {
    return false;
  }

  return true;
}

export function isRepoTableRow(value: unknown): value is RepoTableRow {
  if (!isObject(value)) {
    return false;
  }

  if (!requiredString(value, "name")) {
    return false;
  }

  if (!requiredString(value, "root")) {
    return false;
  }

  if (!requiredString(value, "at")) {
    return false;
  }

  if (!requiredNullableString(value, "headSha")) {
    return false;
  }

  if (!requiredNumber(value, "files")) {
    return false;
  }

  if (!requiredNumber(value, "bytes")) {
    return false;
  }

  if (!requiredNumber(value, "shaCount")) {
    return false;
  }

  if (!requiredNumber(value, "fanIn")) {
    return false;
  }

  if (!optionalString(value, "pkg")) {
    return false;
  }

  return true;
}
