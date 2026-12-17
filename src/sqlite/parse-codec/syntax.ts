/** Факты и области имён проверяются при распаковке тела кэша. */
import {
  isLine,
  isOneOf,
  isPosition,
  isRange,
  isString,
  isStrings,
  optional,
  optionalFields,
  record,
} from "./values.ts";

const FACT_ROLES = ["decl", "call", "ref", "type"];

const DECL_KINDS = [
  "function",
  "class",
  "method",
  "variable",
  "parameter",
  "type",
  "type-parameter",
  "object",
];

const ORIGIN_SOURCES = ["local", "import", "typescript", "signature", "scip"];
const ORIGIN_TARGETS = ["declaration", "binding", "contract", "unresolved"];
const CANDIDATE_TARGETS = ["declaration", "binding", "contract"];
const CANDIDATE_REASONS = ["union", "intersection", "scip"];
const BINDING_SPACES = ["value", "type", "both"];
const LIKELY_VALUES = ["imported", "this-class", "any"];
const ACCESS_VALUES = ["read", "write"];

const TEXT_FIELDS = [
  "inFunction",
  "inClass",
  "parent",
  "object",
  "guard",
  "signature",
  "jsxAttr",
  "overrides",
  "initializedBy",
  "initializedByRepo",
];

const POSITION_FIELDS = [
  "name_start",
  "name_end",
  "call_start",
  "call_end",
  "span_start",
  "span_end",
];

function isOrigin(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.file) &&
    optionalFields(
      value,
      ["symbol", "repo"],
      isString,
    )
  );
}

function isBinding(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.file) &&
    isString(value.symbol) &&
    optional(value.repo, isString)
  );
}

function isImportBinding(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.source) &&
    isString(value.importedName) &&
    optional(value.typeOnly, (flag) => flag === true)
  );
}

function isOriginResolution(value: unknown): boolean {
  return (
    record(value) &&
    isOneOf(value.source, ORIGIN_SOURCES) &&
    isOneOf(value.target, ORIGIN_TARGETS)
  );
}

function isLibrary(value: unknown): boolean {
  return (
    record(value) &&
    isString(value.pkg) &&
    isString(value.name) &&
    optional(value.i, isPosition)
  );
}

function isTargetCandidate(value: unknown): boolean {
  if (!record(value)) return false;

  if (value.kind === "library") return isLibrary(value.lib);

  return (
    value.kind === "indexed" &&
    isBinding(value) &&
    isOneOf(value.target, CANDIDATE_TARGETS)
  );
}

function isTargetCandidates(value: unknown): boolean {
  return (
    record(value) &&
    isOneOf(value.reason, CANDIDATE_REASONS) &&
    typeof value.complete === "boolean" &&
    Array.isArray(value.targets) &&
    value.targets.every(isTargetCandidate)
  );
}

export function isFact(value: unknown): boolean {
  return (
    record(value) &&
    isOneOf(value.role, FACT_ROLES) &&
    isString(value.name) &&
    isString(value.symbol) &&
    isLine(value.line) &&
    optionalFields(
      value,
      TEXT_FIELDS,
      isString,
    ) &&
    optionalFields(
      value,
      POSITION_FIELDS,
      isPosition,
    ) &&
    optional(value.declKind, (kind) => isOneOf(kind, DECL_KINDS)) &&
    optional(value.referenceKind, (kind) => kind === "property-key") &&
    optional(value.args, isStrings) &&
    optional(value.isNew, (flag) => typeof flag === "boolean") &&
    optional(value.origin, isOrigin) &&
    optional(value.binding, isBinding) &&
    optional(value.importBinding, isImportBinding) &&
    optional(value.originResolution, isOriginResolution) &&
    optional(value.lib, isLibrary) &&
    optional(value.targetCandidates, isTargetCandidates) &&
    optional(value.likely, (likely) => isOneOf(likely, LIKELY_VALUES)) &&
    optional(value.access, (access) => isOneOf(access, ACCESS_VALUES))
  );
}

function isScope(value: unknown): boolean {
  return (
    record(value) &&
    isRange(value) &&
    isString(value.name) &&
    isOneOf(value.space, BINDING_SPACES) &&
    optional(value.symbol, isString) &&
    optional(value.initializerCall, isPosition)
  );
}

export function isScopes(value: unknown): boolean {
  return (
    record(value) &&
    Array.isArray(value.bindings) &&
    value.bindings.every(isScope) &&
    Array.isArray(value.valueTypes) &&
    value.valueTypes.every(isPosition)
  );
}
