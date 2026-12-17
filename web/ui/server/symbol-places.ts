import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { PropertyContract } from "../src/api/chain/types.ts";
import {
  SYMBOL_PLACE_ROLES,
  type SymbolPlace,
  type SymbolPlacesPage,
} from "../src/api/symbols/types.ts";
import type { PageQuery } from "./page.ts";
import {
  PROPERTY_CONTRACT_ORIGIN,
  propertyContractParams,
  readPropertyContract,
} from "./property-contract.ts";
import { readSourceBatch } from "./source.ts";

const DIRECT_ORIGIN = `f.origin_home = :repo
  AND f.origin_file_id = (SELECT id FROM fact_string WHERE value = :file)
  AND f.origin_symbol_id = (SELECT id FROM fact_string WHERE value = :symbol)`;

// При известной конечной функции origin указывает на неё, а binding — на результат.
const RESULT_PLACES = `WITH target AS MATERIALIZED (
    SELECT repo, symbol_id, initialized_by_id FROM fact
    WHERE repo = :repo AND file = :file AND role = 'decl'
      AND symbol_id = (SELECT id FROM fact_string WHERE value = :symbol)
  ), results AS MATERIALIZED (
    SELECT d.repo, d.symbol_id, 1 AS is_result
    FROM target t CROSS JOIN fact_data d
    WHERE d.initialized_by_id = t.symbol_id
      AND COALESCE(d.initialized_by_repo, d.repo) = :repo
    UNION ALL
    SELECT repo, symbol_id, 0 FROM target WHERE initialized_by_id IS NOT NULL
  )
  SELECT u.id AS fact_id, r.is_result FROM results r CROSS JOIN fact_data u
  WHERE u.origin_symbol_id = r.symbol_id AND u.origin_home = r.repo
    AND (u.role = 'call' OR (u.role = 'ref' AND u.access = 'read'))
  UNION ALL
  SELECT u.id, r.is_result FROM results r CROSS JOIN fact_data u
  WHERE u.binding_symbol_id = r.symbol_id AND COALESCE(u.binding_repo, u.repo) = r.repo
    AND (u.role = 'call' OR (u.role = 'ref' AND u.access = 'read'))`;

const RESULT_VIA = `SELECT d.name FROM fact d
  WHERE f.origin_target = 'declaration' AND f.candidates_reason IS NULL
    AND d.repo = f.origin_home AND d.file = f.origin_file
    AND d.symbol_id = f.origin_symbol_id AND d.role = 'decl'
    AND d.decl_kind IN ('function', 'method') AND d.name <> f.name
  LIMIT 1`;

const POSSIBLE_FACTS = `SELECT DISTINCT c.fact_id
  FROM candidate_target t
  JOIN fact_target_candidates c ON c.target_id = t.id
  WHERE t.kind = 'indexed' AND t.target_repo = :repo
    AND t.target_file = :file AND t.target_symbol = :symbol`;

const PLACE_ROLE_ORDER = `CASE role ${SYMBOL_PLACE_ROLES.map(
  (role, index) => `WHEN '${role}' THEN ${index}`,
).join(" ")} END`;

type PlacesQuery = PageQuery & { possible?: boolean };

type PlaceRow = Pick<
  SymbolPlace,
  "id" | "position" | "nth" | "repo" | "file" | "line" | "name" | "role"
> & {
  argsJson: string | null;
  nameOffset: number | null;
  viaType: 0 | 1;
  resultUsage: 0 | 1;
  hasCandidates: 0 | 1;
  via: string | null;
  jsxAttr: string | null;
};

export function readPlaces(
  db: IndexDb,
  repo: string,
  file: string,
  symbol: string,
  query: PlacesQuery,
): SymbolPlacesPage {
  return db.transaction(() => {
    const contract = query.possible
      ? undefined
      : readPropertyContract(
          db,
          repo,
          file,
          symbol,
        );

    const { items, ...page } = readPlacePage(
      db,
      { repo, file, symbol },
      query,
      contract,
    );

    const sources = readSourceBatch(db, items);

    const candidates = readCandidates(
      db,
      items.filter((item) => item.hasCandidates),
    );

    return {
      ...page,
      items: items.map(
        ({
          argsJson,
          nameOffset,
          viaType,
          resultUsage,
          hasCandidates,
          via,
          jsxAttr,
          ...row
        }) => {
          const source = sources.get(row.id);

          if (!source) throw new Error("source batch incomplete");

          return {
            ...row,
            args: argsOf(argsJson),
            ...source,
            candidates: candidates.get(row.id),
            ...(viaType === 1 ? { viaType: true } : {}),
            ...(resultUsage ? { resultUsage: true } : {}),
            ...(via ? { via } : {}),
            ...(jsxAttr ? { jsxAttr } : {}),
          };
        },
      ),
    };
  })();
}

function readPlacePage(
  db: IndexDb,
  target: Pick<PropertyContract, "repo" | "file" | "symbol">,
  query: PlacesQuery,
  contract: PropertyContract | undefined,
): Omit<SymbolPlacesPage, "items"> & { items: PlaceRow[] } {
  const args = contract
    ? { ...target, ...propertyContractParams(contract) }
    : target;

  const viaContract = `(${PROPERTY_CONTRACT_ORIGIN} AND f.reference_kind IS NULL)`;

  const where = contract
    ? `(${DIRECT_ORIGIN}) OR ${viaContract}`
    : DIRECT_ORIGIN;

  // Одно место может совпасть по origin и binding. Прямое использование приоритетнее.
  const selected = query.possible
    ? `SELECT fact_id, 0 AS resultUsage, 0 AS related FROM (${POSSIBLE_FACTS})`
    : `SELECT fact_id, MIN(is_result) AS resultUsage, MAX(related) AS related FROM (
        SELECT f.id AS fact_id, 0 AS is_result, 0 AS related FROM fact_data f WHERE ${where}
        UNION ALL SELECT fact_id, is_result, 1 FROM (${RESULT_PLACES})
      ) GROUP BY fact_id`;

  const counts = db
    .prepare<
      typeof args,
      { role: SymbolPlace["role"]; count: number; results: number }
    >(
      `SELECT role, COUNT(*) AS count, SUM(resultUsage) AS results
       FROM (${selected}) CROSS JOIN fact_data f WHERE f.id = fact_id GROUP BY role`,
    )
    .all(args);

  const roleCounts = { decl: 0, type: 0, ref: 0, call: 0 };
  const resultCounts = { ...roleCounts };
  let total = 0;

  for (const { role, count, results } of counts) {
    roleCounts[role] = count;
    resultCounts[role] = results;
    total += count;
  }

  const page = {
    total,
    roleCounts,
    resultCounts,
    possibleTotal: query.possible
      ? total
      : db
          .prepare<typeof target, { count: number }>(
            `SELECT COUNT(*) AS count FROM (${POSSIBLE_FACTS})`,
          )
          .get(target)!.count,
    page: query.page,
    pageSize: query.pageSize,
  };

  const offset = Math.min(query.page * query.pageSize, Number.MAX_SAFE_INTEGER);

  if (offset >= total) return { ...page, items: [] };

  const viaType = contract ? `CASE WHEN ${viaContract} THEN 1 ELSE 0 END` : "0";

  const items = db
    .prepare<typeof args & { limit: number; offset: number }, PlaceRow>(
      `
      SELECT id, repo, file, line, role, name, args_json AS argsJson, jsx_attr AS jsxAttr,
        name_start AS nameOffset, ${viaType} AS viaType, resultUsage,
        CASE WHEN related THEN (${RESULT_VIA}) END AS via,
        candidates_reason IS NOT NULL AS hasCandidates,
        ROW_NUMBER() OVER (PARTITION BY repo, file, line ORDER BY id) - 1 AS position,
        ROW_NUMBER() OVER (PARTITION BY repo, file, line, name ORDER BY id) - 1 AS nth
      FROM (${selected}) CROSS JOIN fact f WHERE f.id = fact_id
      ORDER BY ${PLACE_ROLE_ORDER}, repo, file, line, id LIMIT :limit OFFSET :offset
  `,
    )
    .all({ ...args, limit: query.pageSize, offset });

  return { ...page, items };
}

function readCandidates(db: IndexDb, items: readonly PlaceRow[]) {
  const result = new Map<number, NonNullable<SymbolPlace["candidates"]>>();

  if (items.length === 0) return result;

  const rows = db
    .prepare<[string], { id: number; name: string; complete: 0 | 1 }>(
      `SELECT c.fact_id AS id, f.candidates_complete AS complete,
        COALESCE((
          SELECT COALESCE(NULLIF(d.in_class, '') || '.', '') || d.name
          FROM fact d
          WHERE d.repo = t.target_repo AND d.file = t.target_file AND d.role = 'decl'
            AND d.symbol_id = (SELECT id FROM fact_string WHERE value = t.target_symbol)
          ORDER BY d.line, d.id LIMIT 1
        ), t.target_symbol, l.pkg || ' · ' || l.name) AS name
       FROM fact_target_candidates c
       JOIN fact_data f ON f.id = c.fact_id
       JOIN candidate_target t ON t.id = c.target_id
       LEFT JOIN lib l ON l.id = t.lib_id
       WHERE c.fact_id IN (SELECT value FROM json_each(?))
       GROUP BY c.fact_id, c.target_id
       ORDER BY c.fact_id, MIN(c.ord)`,
    )
    .all(JSON.stringify(items.map((item) => item.id)));

  for (const { id, name, complete } of rows) {
    const entry = result.get(id) ?? { names: [], complete: complete === 1 };
    entry.names.push(name);
    result.set(id, entry);
  }

  return result;
}

function argsOf(raw: string | null): string[] {
  if (raw === null) return [];

  const value: unknown = JSON.parse(raw);

  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string")
  ) {
    throw new Error("invalid call arguments");
  }

  return value;
}
