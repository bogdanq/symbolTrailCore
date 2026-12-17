/** Имена сохраняются: планы чтения используют те же семейства адресных индексов. */
export const FACT_LIBRARY_INDEX = {
  name: "fact_lib",
  sql: `CREATE INDEX fact_lib ON fact_data(repo, lib_id)
    WHERE lib_id IS NOT NULL`,
} as const;

export const FACT_CONTEXT_INDEXES = [
  {
    name: "fact_decl_repo",
    sql: `CREATE INDEX fact_decl_repo ON fact_data(repo)
      WHERE role = 'decl'`,
  },
  {
    name: "fact_write_repo",
    sql: `CREATE INDEX fact_write_repo ON fact_data(repo, file_id)
      WHERE role = 'ref' AND access = 'write'`,
  },
] as const;

export const FACT_INDEXES = [
  FACT_LIBRARY_INDEX,
  ...FACT_CONTEXT_INDEXES,
  {
    name: "fact_origin",
    sql: `CREATE INDEX fact_origin ON fact_data(origin_symbol_id, origin_home)
      WHERE origin_symbol_id IS NOT NULL`,
  },
  {
    name: "fact_file_line",
    sql: "CREATE INDEX fact_file_line ON fact_data(repo, file_id, line)",
  },
  {
    name: "fact_name",
    sql: "CREATE INDEX fact_name ON fact_data(repo, name)",
  },
  {
    name: "fact_parent",
    sql: `CREATE INDEX fact_parent ON fact_data(parent_id, repo)
      WHERE parent_id IS NOT NULL`,
  },
  {
    name: "fact_symbol_role",
    sql: "CREATE INDEX fact_symbol_role ON fact_data(symbol_id, repo, role)",
  },
  {
    name: "fact_overrides",
    sql: `CREATE INDEX fact_overrides ON fact_data(overrides_id, repo)
      WHERE overrides_id IS NOT NULL`,
  },
  {
    name: "fact_binding",
    sql: `CREATE INDEX fact_binding
      ON fact_data(binding_symbol_id, COALESCE(binding_repo, repo))
      WHERE binding_symbol_id IS NOT NULL`,
  },
  {
    name: "fact_initialized_by",
    sql: `CREATE INDEX fact_initialized_by
      ON fact_data(initialized_by_id, COALESCE(initialized_by_repo, repo))
      WHERE initialized_by_id IS NOT NULL`,
  },
  {
    name: "fact_type_unresolved",
    sql: `CREATE INDEX fact_type_unresolved ON fact_data(origin_home, name)
      WHERE role = 'type' AND parent_id IS NOT NULL
        AND origin_symbol_id IS NULL`,
  },
  ...["in_function", "in_class", "origin_file", "binding_file"].map(
    (column) => ({
      name: `fact_${column}`,
      sql: `CREATE INDEX fact_${column} ON fact_data(${column}_id)
      WHERE ${column}_id IS NOT NULL`,
    }),
  ),
] as const;
