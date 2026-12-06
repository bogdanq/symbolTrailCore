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

const PLACE_ROLE_ORDER = `CASE role ${SYMBOL_PLACE_ROLES.map(
  (role, index) => `WHEN '${role}' THEN ${index}`,
).join(" ")} END`;

type PlaceRow = Omit<
  SymbolPlace,
  "args" | "source" | "sourceError" | "column" | "viaType"
> & {
  argsJson: string | null;
  nameOffset: number | null;
  viaType: 0 | 1;
};

export function readPlaces(
  db: IndexDb,
  repo: string,
  file: string,
  symbol: string,
  query: PageQuery,
): SymbolPlacesPage {
  return db.transaction(() => {
    const contract = readPropertyContract(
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

    return {
      ...page,
      items: items.map(({ argsJson, nameOffset, viaType, ...row }) => {
        const source = sources.get(row.id);

        if (!source) throw new Error("source batch incomplete");

        return {
          ...row,
          args: argsOf(argsJson),
          ...source,
          ...(viaType === 1 ? { viaType: true } : {}),
        };
      }),
    };
  })();
}

function readPlacePage(
  db: IndexDb,
  target: Pick<PropertyContract, "repo" | "file" | "symbol">,
  query: PageQuery,
  contract: PropertyContract | undefined,
): Omit<SymbolPlacesPage, "items"> & { items: PlaceRow[] } {
  const args = contract
    ? { ...target, ...propertyContractParams(contract) }
    : target;

  const viaContract = `(${PROPERTY_CONTRACT_ORIGIN} AND f.reference_kind IS NULL)`;

  const where = contract
    ? `(${DIRECT_ORIGIN}) OR ${viaContract}`
    : DIRECT_ORIGIN;

  const matching = `FROM fact f WHERE ${where}`;

  const counts = db
    .prepare<typeof args, { role: SymbolPlace["role"]; count: number }>(
      `SELECT role, COUNT(*) AS count ${matching} GROUP BY role`,
    )
    .all(args);

  const roleCounts = { decl: 0, type: 0, ref: 0, call: 0 };
  let total = 0;

  for (const { role, count } of counts) {
    roleCounts[role] = count;
    total += count;
  }

  const page = {
    total,
    roleCounts,
    page: query.page,
    pageSize: query.pageSize,
  };

  const offset = Math.min(query.page * query.pageSize, Number.MAX_SAFE_INTEGER);

  if (offset >= total) return { ...page, items: [] };

  const viaType = contract ? `CASE WHEN ${viaContract} THEN 1 ELSE 0 END` : "0";

  const items = db
    .prepare<typeof args & { limit: number; offset: number }, PlaceRow>(
      `
      SELECT id, repo, file, line, role, name, args_json AS argsJson,
        name_start AS nameOffset, ${viaType} AS viaType,
        ROW_NUMBER() OVER (PARTITION BY repo, file, line ORDER BY id) - 1 AS position,
        ROW_NUMBER() OVER (PARTITION BY repo, file, line, name ORDER BY id) - 1 AS nth
      ${matching}
      ORDER BY ${PLACE_ROLE_ORDER}, repo, file, line, id LIMIT :limit OFFSET :offset
  `,
    )
    .all({ ...args, limit: query.pageSize, offset });

  return { ...page, items };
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
