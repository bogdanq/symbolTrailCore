import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { Page } from "../src/api/common/types.ts";
import type { SymbolPlace } from "../src/api/symbols/types.ts";
import type { PageQuery } from "./page.ts";
import { readSourceBatch } from "./source.ts";

const PLACES_WHERE = `FROM fact WHERE origin_home = :repo AND role = 'call'
  AND origin_file = :file AND origin_symbol = :symbol`;

type PlaceRow = Omit<SymbolPlace, "args" | "source" | "sourceError"> & {
  args_json: string | null;
};

export function readPlaces(
  db: IndexDb,
  repo: string,
  file: string,
  symbol: string,
  query: PageQuery,
): Page<SymbolPlace> {
  const args = { repo, file, symbol };

  const count = db
    .prepare<typeof args, { n: number }>(`SELECT COUNT(*) AS n ${PLACES_WHERE}`)
    .get(args);

  if (!count) throw new Error("count");

  const rows = db
    .prepare<typeof args & { limit: number; offset: number }, PlaceRow>(
      `
    WITH places AS (
      SELECT id, repo, file, line, name, args_json,
        ROW_NUMBER() OVER (PARTITION BY repo, file, line ORDER BY id) - 1 AS position,
        ROW_NUMBER() OVER (PARTITION BY repo, file, line, name ORDER BY id) - 1 AS nth
      ${PLACES_WHERE}
    ) SELECT * FROM places ORDER BY repo, file, line, id LIMIT :limit OFFSET :offset
  `,
    )
    .all({
      ...args,
      limit: query.pageSize,
      offset: Math.min(query.page * query.pageSize, Number.MAX_SAFE_INTEGER),
    });

  const sources = readSourceBatch(db, rows);

  return {
    items: rows.map(({ args_json, ...row }) => {
      const source = sources.get(row.id);

      if (!source) throw new Error("source batch incomplete");

      return { ...row, args: argsOf(args_json), ...source };
    }),
    total: count.n,
    page: query.page,
    pageSize: query.pageSize,
  };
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
