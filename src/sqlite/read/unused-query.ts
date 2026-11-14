/** SQL-условия использования объявлений, включая точные позиции экспортов. */
import { FACT_COLUMNS, FACT_JOINS } from "./fact-row";

/**
 * Имена, до которых доходит prod/test import, включая цепочку reexport
 * (`b.js` import `foo` из barrel, barrel `export { foo }` из `a.js`).
 * `prod = 1` — импортёр без `tag: "test"`. `*` — импорт пространства имён.
 * Импорт ради выполнения файла не является использованием его экспортов.
 * Обратное замыкание ограничивает пути выбранными файлами и точными витринами.
 * Материализация витрин исключает повторный обход export для каждого кандидата.
 */
function importedNameCte(placeholders: string): string {
  return `
WITH RECURSIVE selected(repo, file, file_id) AS (
  SELECT repo, file, id FROM fact_file
  WHERE repo = ? AND file IN (${placeholders})
), relevant(repo, file) AS (
  SELECT repo, file FROM selected
  UNION
  SELECT x.repo, x.file FROM export x
  JOIN selected t ON t.repo = x.repo AND t.file = x.decl_file
  WHERE x.decl_offset IS NOT NULL
  UNION
  SELECT e.repo, e.from_file FROM relevant r
  CROSS JOIN file_edge e INDEXED BY file_edge_in_same
    ON e.repo = r.repo AND e.to_file = r.file
    AND e.to_repo IS NULL AND e.kind = 'reexport'
  UNION
  SELECT e.repo, e.from_file FROM relevant r
  CROSS JOIN file_edge e INDEXED BY file_edge_in_other
    ON e.to_repo = r.repo AND e.to_file = r.file
    AND e.to_repo IS NOT NULL AND e.kind = 'reexport'
), imported(repo, file, name, prod) AS (
  SELECT r.repo, r.file, s.name,
         CASE WHEN iff.tag IS NULL THEN 1 ELSE 0 END
  FROM relevant r
  CROSS JOIN file_edge e INDEXED BY file_edge_in_same
    ON e.repo = r.repo AND e.to_file = r.file
    AND e.to_repo IS NULL
  JOIN edge_specifier s ON s.edge_id = e.id
  JOIN file iff ON iff.repo = e.repo AND iff.id = e.from_file
  WHERE e.kind = 'import' AND e.side_effect IS NULL
  UNION
  SELECT r.repo, r.file, s.name,
         CASE WHEN iff.tag IS NULL THEN 1 ELSE 0 END
  FROM relevant r
  CROSS JOIN file_edge e INDEXED BY file_edge_in_other
    ON e.to_repo = r.repo AND e.to_file = r.file
    AND e.to_repo IS NOT NULL
  JOIN edge_specifier s ON s.edge_id = e.id
  JOIN file iff ON iff.repo = e.repo AND iff.id = e.from_file
  WHERE e.kind = 'import' AND e.side_effect IS NULL
  UNION
  SELECT COALESCE(e.to_repo, e.repo), e.to_file,
         CASE WHEN s.name = '*' THEN i.name ELSE s.name END,
         i.prod
  FROM imported i
  CROSS JOIN file_edge e INDEXED BY file_edge_from
    ON e.kind = 'reexport' AND e.repo = i.repo AND e.from_file = i.file
  JOIN relevant r
    ON r.repo = COALESCE(e.to_repo, e.repo) AND r.file = e.to_file
  JOIN edge_specifier s ON s.edge_id = e.id
    AND (s.name = i.name OR s.name = '*' OR i.name = '*')
  WHERE NOT (s.name = '*' AND i.name = 'default')
    AND NOT EXISTS (
      SELECT 1 FROM export x
      WHERE x.repo = i.repo AND x.file = i.file AND x.decl_offset IS NOT NULL
        AND (
          (i.name = '*' AND s.name = '*')
          OR x.name = CASE WHEN s.name = '*' THEN i.name ELSE s.name END
        )
    )
    AND NOT (
      i.name = '*' AND s.name = '*' AND EXISTS (
        SELECT 1 FROM export x
        WHERE x.repo = COALESCE(e.to_repo, e.repo) AND x.file = e.to_file
          AND x.decl_offset IS NOT NULL
      )
    )
), imported_targets(repo, file, decl_offset, prod) AS MATERIALIZED (
  SELECT x.repo, x.decl_file, x.decl_offset, i.prod
  FROM imported i
  JOIN export x ON x.repo = i.repo AND x.file = i.file
    AND (i.name = '*' OR x.name = i.name)
  WHERE x.decl_offset IS NOT NULL
)
`;
}

export function unusedDeclarationsQuery(placeholders: string): string {
  return `${importedNameCte(placeholders)}
       SELECT ${FACT_COLUMNS}
       FROM selected t CROSS JOIN fact_data hit INDEXED BY fact_file_line
       JOIN fact f ON f.id = hit.id ${FACT_JOINS}
       JOIN file fl ON fl.repo = f.repo AND fl.id = f.file
       WHERE hit.repo = t.repo AND hit.file_id = t.file_id
         AND hit.role = 'decl' AND f.role = 'decl'
         AND NOT (f.decl_kind = 'method' AND f.name = 'constructor')
         AND NOT (f.decl_kind IN ('function', 'class', 'type', 'object') AND f.name = 'anonymous')
         AND NOT (
           f.decl_kind = 'variable' AND f.parent_id IS NOT NULL AND EXISTS (
             SELECT 1 FROM fact p
             WHERE p.repo = f.repo AND p.role = 'decl' AND p.decl_kind = 'type'
               AND p.symbol_id = f.parent_id
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM fact u
           JOIN file uf ON uf.repo = u.repo AND uf.id = u.file
           WHERE u.origin_home = f.repo AND u.origin_symbol_id = f.symbol_id
             AND u.role IN ('call', 'ref', 'type')
             AND (fl.tag = 'test' OR uf.tag IS NULL)
         )
         AND NOT EXISTS (
           SELECT 1 FROM fact u
           JOIN file uf ON uf.repo = u.repo AND uf.id = u.file
           WHERE COALESCE(u.binding_repo, u.repo) = f.repo AND u.binding_symbol_id = f.symbol_id
             AND u.role IN ('call', 'ref', 'type')
             AND (fl.tag = 'test' OR uf.tag IS NULL)
         )
         AND NOT EXISTS (
           SELECT 1 FROM fact o
           JOIN file ofl ON ofl.repo = o.repo AND ofl.id = o.file
           WHERE o.overrides_id = f.symbol_id AND o.role = 'decl' AND o.repo = f.repo
             AND (fl.tag = 'test' OR ofl.tag IS NULL)
         )
         AND NOT EXISTS (
           SELECT 1 FROM imported i
           WHERE (fl.tag = 'test' OR i.prod = 1)
             AND i.repo = f.repo AND i.file = f.file
             AND (i.name = f.name OR i.name = '*')
             AND (
               NOT EXISTS (
                 SELECT 1 FROM export x
                 WHERE x.repo = f.repo AND x.file = f.file
                   AND x.decl_offset IS NOT NULL
               )
               OR EXISTS (
                 SELECT 1 FROM export x
                 WHERE x.repo = f.repo AND x.file = f.file
                   AND x.name = f.name AND x.decl_offset IS NULL
               )
             )
         )
         AND NOT EXISTS (
           SELECT 1 FROM imported_targets i
           WHERE (fl.tag = 'test' OR i.prod = 1)
             AND i.repo = f.repo AND i.file = f.file
             AND f.decl_kind IS NOT 'parameter'
             AND i.decl_offset >= d.span_start AND i.decl_offset < d.span_end
             AND NOT EXISTS (
               SELECT 1 FROM fact nested
               JOIN decl nd ON nd.fact_id = nested.id
               WHERE nested.repo = f.repo AND nested.file = f.file
                 AND nested.role = 'decl' AND nested.decl_kind IS NOT 'parameter'
                 AND i.decl_offset >= nd.span_start AND i.decl_offset < nd.span_end
                 AND (
                   nd.span_end - nd.span_start < d.span_end - d.span_start
                   OR (
                     nd.span_end - nd.span_start = d.span_end - d.span_start
                     AND nested.symbol_id <> f.symbol_id
                   )
                 )
             )
         )
       ORDER BY f.file, f.line`;
}
