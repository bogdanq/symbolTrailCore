import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { PropertyContract } from "../src/api/chain/types.ts";

export const PROPERTY_CONTRACT_ORIGIN = `f.origin_home = :contractRepo
  AND f.origin_file_id = (SELECT id FROM fact_string WHERE value = :contractFile)
  AND f.origin_symbol_id = (SELECT id FROM fact_string WHERE value = :contractSymbol)`;

export function propertyContractParams(contract: PropertyContract | undefined) {
  return {
    contractRepo: contract?.repo ?? null,
    contractFile: contract?.file ?? null,
    contractSymbol: contract?.symbol ?? null,
  };
}

export function readPropertyContract(
  db: IndexDb,
  repo: string,
  file: string,
  symbol: string,
): PropertyContract | undefined {
  // Сначала выбираем ключ по позиции, затем проверяем его сохранённую цель.
  const rows = db
    .prepare<{ repo: string; file: string; symbol: string }, PropertyContract>(
      `
    SELECT key.origin_home AS repo, target_file.value AS file,
      target_symbol.value AS symbol, source_file.file AS keyFile,
      key.name AS keyName, key.line AS keyLine
    FROM fact_string selected CROSS JOIN fact_data declaration
    JOIN fact_file source_file ON source_file.id = declaration.file_id
    JOIN decl member_span ON member_span.fact_id = declaration.id
    JOIN fact_data owner ON owner.symbol_id = declaration.parent_id
      AND owner.repo = declaration.repo AND owner.file_id = declaration.file_id
      AND owner.role = 'decl' AND owner.decl_kind IN ('variable', 'object')
    JOIN decl owner_span ON owner_span.fact_id = owner.id
      AND owner_span.span_start < member_span.span_start
      AND owner_span.span_end >= member_span.span_end
    JOIN fact_data key ON key.id = (
      SELECT candidate.id FROM fact_data candidate
      WHERE candidate.repo = declaration.repo AND candidate.file_id = declaration.file_id
        AND candidate.in_class_id IS declaration.in_class_id
        AND candidate.in_function_id IS declaration.in_function_id
        AND candidate.reference_kind = 'property-key'
        AND candidate.name_start >= owner_span.span_start
        AND candidate.name_end <= owner_span.span_end
        AND (
          (declaration.decl_kind IN ('function', 'class')
            AND candidate.name_end <= member_span.span_start)
          OR (declaration.decl_kind IN ('variable', 'method')
            AND candidate.line = declaration.line
            AND candidate.name_start >= member_span.span_start
            AND candidate.name_end <= member_span.span_end)
        )
      ORDER BY CASE WHEN declaration.decl_kind IN ('function', 'class')
        THEN -candidate.name_start ELSE candidate.name_start END, candidate.id
      LIMIT 1
    )
    JOIN fact_string target_file ON target_file.id = key.origin_file_id
    JOIN fact_string target_symbol ON target_symbol.id = key.origin_symbol_id
    WHERE selected.value = :symbol AND declaration.symbol_id = selected.id
      AND declaration.repo = :repo AND declaration.role = 'decl'
      AND (:file = '' OR source_file.file = :file)
      AND declaration.name IN (key.name, '"' || key.name || '"', '''' || key.name || '''')
      AND key.origin_target = 'contract'
      AND key.candidates_reason IS NULL
      AND (key.origin_home <> declaration.repo OR key.origin_symbol_id <> declaration.symbol_id)
    LIMIT 2
  `,
    )
    .all({ repo, file, symbol });

  return rows.length === 1 ? rows[0] : undefined;
}
