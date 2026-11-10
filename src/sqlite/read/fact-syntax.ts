/** Синтаксические свойства факта без разрешённых межфайловых связей. */
import type { Fact } from "../../code-index/fact-graph";
import type { FactSqlRow } from "./fact-row";

export function syntaxFromSqlRow(row: FactSqlRow): Fact {
  const fact: Fact = {
    role: row.role,
    name: row.name,
    symbol: row.symbol,
    line: row.line,
  };

  if (row.decl_kind != null) fact.declKind = row.decl_kind;

  if (row.name_start != null) fact.name_start = row.name_start;

  if (row.name_end != null) fact.name_end = row.name_end;

  if (row.reference_kind != null) fact.referenceKind = row.reference_kind;

  if (row.call_start != null) fact.call_start = row.call_start;

  if (row.call_end != null) fact.call_end = row.call_end;

  if (row.in_function != null) fact.inFunction = row.in_function;

  if (row.in_class != null) fact.inClass = row.in_class;

  if (row.parent != null) fact.parent = row.parent;

  if (row.likely != null) fact.likely = row.likely;

  if (row.object != null) fact.object = row.object;

  if (row.guard != null) fact.guard = row.guard;

  if (row.access != null) fact.access = row.access;

  if (row.jsx_attr != null) fact.jsxAttr = row.jsx_attr;

  if (row.overrides != null) fact.overrides = row.overrides;

  if (row.signature != null) fact.signature = row.signature;

  if (row.span_start != null) fact.span_start = row.span_start;

  if (row.span_end != null) fact.span_end = row.span_end;

  if (row.is_new === 1) fact.isNew = true;

  if (row.import_source != null && row.import_name != null) {
    fact.importBinding = {
      source: row.import_source,
      importedName: row.import_name,
      ...(row.import_type_only === 1 ? { typeOnly: true } : {}),
    };
  }

  return fact;
}
