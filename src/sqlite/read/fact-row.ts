/** Декодер строк SQL-срезов в факты с разрешёнными связями. */
import type {
  Fact,
  OriginSource,
  OriginTarget,
} from "../../code-index/fact-graph";
import { syntaxFromSqlRow } from "./fact-syntax";
import { factArgumentsFromRow } from "./fact-arguments";

export type FactSqlRow = {
  id: number;
  repo: string;
  file: string;
  line: number;
  name_start: number | null;
  name_end: number | null;
  reference_kind: Fact["referenceKind"] | null;
  call_start: number | null;
  call_end: number | null;
  role: Fact["role"];
  name: string;
  symbol: string;
  decl_kind: Fact["declKind"] | null;
  in_function: string | null;
  in_class: string | null;
  parent: string | null;
  origin_file: string | null;
  origin_symbol: string | null;
  origin_repo: string | null;
  origin_source: OriginSource | null;
  origin_target: OriginTarget | null;
  binding_file: string | null;
  binding_symbol: string | null;
  binding_repo: string | null;
  initialized_by: string | null;
  initialized_by_repo: string | null;
  candidates_reason: NonNullable<Fact["targetCandidates"]>["reason"] | null;
  candidates_complete: 0 | 1 | null;
  likely: Fact["likely"] | null;
  object: string | null;
  is_new: number | null;
  guard: string | null;
  access: Fact["access"] | null;
  jsx_attr: string | null;
  overrides: string | null;
  args_json: string | null;
  signature: string | null;
  span_start: number | null;
  span_end: number | null;
  import_source: string | null;
  import_name: string | null;
  import_type_only: 1 | null;
  lib_pkg: string | null;
  lib_name: string | null;
  lib_signature: string | null;
  lib_version: string | null;
  lib_symbol: string | null;
};

export const FACT_COLUMNS = `
         f.id AS id, f.repo, f.file, f.line, f.role, f.name, f.symbol,
         f.name_start, f.name_end, f.reference_kind, f.call_start, f.call_end,
         f.decl_kind, f.in_function, f.in_class, f.parent,
         f.origin_file, f.origin_symbol, f.origin_repo, f.origin_source, f.origin_target,
         f.binding_file, f.binding_symbol, f.binding_repo,
         f.initialized_by, f.initialized_by_repo,
         f.candidates_reason, f.candidates_complete,
         f.likely, f.object, f.is_new, f.guard, f.access, f.jsx_attr, f.overrides, f.args_json,
         d.signature, d.span_start, d.span_end,
         d.import_source, d.import_name, d.import_type_only,
         l.pkg AS lib_pkg, l.name AS lib_name, l.signature AS lib_signature,
         l.version AS lib_version, l.symbol AS lib_symbol`;

export const FACT_JOINS = `
  LEFT JOIN decl d ON d.fact_id = f.id
  LEFT JOIN lib l ON l.id = f.lib_id
`;

const FACT_FROM = `FROM fact f ${FACT_JOINS}`;

export const FACT_SELECT = `SELECT ${FACT_COLUMNS} ${FACT_FROM}`;

export function factFromSqlRow(row: FactSqlRow, includeLibrary = true): Fact {
  const fact = syntaxFromSqlRow(row);

  if (row.origin_file != null) {
    fact.origin = { file: row.origin_file };

    if (row.origin_symbol != null) fact.origin.symbol = row.origin_symbol;

    if (row.origin_repo != null) fact.origin.repo = row.origin_repo;

    if (row.origin_source != null && row.origin_target != null) {
      fact.originResolution = {
        source: row.origin_source,
        target: row.origin_target,
      };
    }
  }

  if (row.binding_file != null && row.binding_symbol != null) {
    fact.binding = { file: row.binding_file, symbol: row.binding_symbol };

    if (row.binding_repo != null) fact.binding.repo = row.binding_repo;
  }

  if (row.initialized_by != null) {
    fact.initializedBy = row.initialized_by;

    if (row.initialized_by_repo != null)
      fact.initializedByRepo = row.initialized_by_repo;
  }

  const args = factArgumentsFromRow(row);

  if (args !== undefined) fact.args = args;

  if (includeLibrary && row.lib_pkg != null && row.lib_name != null) {
    fact.lib = { pkg: row.lib_pkg, name: row.lib_name };
  }

  return fact;
}
