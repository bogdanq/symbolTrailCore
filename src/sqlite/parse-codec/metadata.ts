/** Структура импортов и черновика экспортов, используемых до чтения фактов. */
import {
  isLine,
  isPosition,
  isRange,
  isString,
  isStrings,
  optional,
  record,
} from "./values.ts";

function isExportSite(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.file) &&
    isLine(value.line) &&
    optional(value.offset, isPosition)
  );
}

function isDraftBinding(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.local) &&
    isString(value.source) &&
    isString(value.importedName)
  );
}

function isNamedExport(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.local) &&
    isString(value.exported) &&
    isLine(value.line)
  );
}

function isExportSpecifier(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.imported) &&
    isString(value.exported) &&
    isLine(value.line)
  );
}

function isExportNamespace(value: unknown): boolean {
  return record(value) && isString(value.name) && isLine(value.line);
}

function isFromExport(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.source) &&
    typeof value.star === "boolean" &&
    Array.isArray(value.specs) &&
    value.specs.every(isExportSpecifier) &&
    optional(value.namespace, isExportNamespace)
  );
}

export function isExportDraft(value: unknown): boolean {
  return (
    record(value) &&
    record(value.local) &&
    Object.values(value.local).every(isExportSite) &&
    Array.isArray(value.bindings) &&
    value.bindings.every(isDraftBinding) &&
    Array.isArray(value.named) &&
    value.named.every(isNamedExport) &&
    Array.isArray(value.from) &&
    value.from.every(isFromExport)
  );
}

function isImportRange(value: unknown): boolean {
  if (!record(value)) return false;

  return ["line", "column", "endLine", "endColumn"].every((key) =>
    isLine(value[key]),
  );
}

function isNameLines(value: unknown): boolean {
  return record(value) && Object.values(value).every(isLine);
}

function isLoaderFactory(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.name) &&
    isPosition(value.start) &&
    optional(value.member, isString)
  );
}

function isLoaderResult(value: unknown): boolean {
  return (
    record(value) &&
    isRange(value) &&
    isString(value.name) &&
    isLoaderFactory(value.factory) &&
    optional(value.bindingEnd, isPosition)
  );
}

export function isImport(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.source) &&
    isStrings(value.specifiers) &&
    (value.kind === "import" || value.kind === "reexport") &&
    optional(value.sideEffect, (flag) => flag === true) &&
    optional(value.line, isLine) &&
    optional(value.nameLine, isNameLines) &&
    optional(value.importRange, isImportRange) &&
    optional(value.loaderResult, isLoaderResult)
  );
}
