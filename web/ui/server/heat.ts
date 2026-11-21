import type { IndexDb } from "../../../src/sqlite/open.ts";
import type { HeatRow } from "../src/api/heat/types.ts";
import { asInt, intOrNull } from "./sql-util.ts";
import type { SqlInt } from "./sql-util.ts";

const HEAT_SQL = `
SELECT
  f.id AS id,
  f.size AS size,
  MAX(b."end") AS lines,
  COUNT(DISTINCT b.sha) AS shas
FROM file f
LEFT JOIN blame b ON b.repo = f.repo AND b.file = f.id
WHERE f.repo = ?
  AND (
    ? = ''
    OR f.id = ?
    OR substr(f.id, 1, length(?) + 1) = ? || '/'
  )
GROUP BY f.repo, f.id
ORDER BY f.id
`;

type HeatSqlRow = {
  id: string;
  lines: SqlInt;
  shas: SqlInt;
  size: SqlInt;
};

export function readHeat(db: IndexDb, repo: string, prefix: string): HeatRow[] {
  if (repo === "") {
    return [];
  }

  const rows = db
    .prepare<[string, string, string, string, string], HeatSqlRow>(HEAT_SQL)
    .all(repo, prefix, prefix, prefix, prefix);

  const heat: HeatRow[] = [];

  for (const row of rows) {
    heat.push(toHeat(row));
  }

  return heat;
}

function toHeat(row: HeatSqlRow): HeatRow {
  return {
    id: row.id,
    lines: intOrNull(row.lines),
    shas: asInt(row.shas),
    size: intOrNull(row.size),
  };
}
