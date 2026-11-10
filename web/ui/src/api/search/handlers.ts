import type { SourceSlice } from "../source/types";
import type {
  FileGroup,
  SearchHit,
  SearchPage,
  Suggestion,
  SuggestResult,
} from "./types";

export function isSearchObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isSearchHit(value: unknown): value is SearchHit {
  return (
    isSearchObject(value) &&
    typeof value.world === "string" &&
    typeof value.repo === "string" &&
    typeof value.path === "string" &&
    isNonnegativeInteger(value.line) &&
    value.line > 0 &&
    typeof value.text === "string"
  );
}

function isFileGroup(value: unknown): value is FileGroup {
  return (
    isSearchObject(value) &&
    typeof value.world === "string" &&
    typeof value.repo === "string" &&
    typeof value.path === "string" &&
    Array.isArray(value.hits) &&
    value.hits.every(isSearchHit)
  );
}

function isSuggestion(value: unknown): value is Suggestion {
  return (
    isSearchObject(value) &&
    typeof value.id === "string" &&
    typeof value.label === "string" &&
    typeof value.hint === "string" &&
    typeof value.value === "string" &&
    (value.kind === "predicate" ||
      value.kind === "world" ||
      value.kind === "repo" ||
      value.kind === "file" ||
      value.kind === "symbol") &&
    (value.filter === undefined ||
      value.filter === "world" ||
      value.filter === "repo" ||
      value.filter === "file")
  );
}

function isSearchPage(value: unknown): value is SearchPage {
  return (
    isSearchObject(value) &&
    Array.isArray(value.groups) &&
    value.groups.every(isFileGroup) &&
    isNonnegativeInteger(value.total) &&
    isNonnegativeInteger(value.page) &&
    isNonnegativeInteger(value.pageSize) &&
    value.pageSize > 0 &&
    (value.unit === "files" || value.unit === "hits")
  );
}

function isSuggestResult(value: unknown): value is SuggestResult {
  return (
    isSearchObject(value) &&
    Array.isArray(value.items) &&
    value.items.every(isSuggestion) &&
    typeof value.emptyLabel === "string" &&
    typeof value.overflowNote === "string" &&
    (value.nextCursor === null || typeof value.nextCursor === "string")
  );
}

function isSearchSource(value: unknown): value is SourceSlice {
  return (
    isSearchObject(value) &&
    typeof value.absPath === "string" &&
    typeof value.text === "string" &&
    isNonnegativeInteger(value.startLine) &&
    value.startLine > 0
  );
}

export function readSearchPage(value: unknown): SearchPage {
  if (!isSearchPage(value)) {
    throw new Error("ответ поиска не разобран");
  }

  return value;
}

export function readSuggestions(value: unknown): SuggestResult {
  if (!isSuggestResult(value)) {
    throw new Error("подсказки не разобраны");
  }

  return value;
}

export function readSearchSource(value: unknown): SourceSlice {
  if (!isSearchSource(value)) {
    throw new Error("исходник не разобран");
  }

  return value;
}
