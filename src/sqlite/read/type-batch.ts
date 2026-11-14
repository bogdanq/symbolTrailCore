/** Пакетные связи типов с членами и объявлениями, использующими тип. */
import type { IndexDb } from "../open";
import type { FactTarget, StoredDecl } from "../types";
import { selectedFactRows } from "./fact-selection";
import { createFactDecoder } from "./fact-libraries";
import { sqlTypeParents, type TypeTarget } from "./type-parents";
import { targetKey, requireTargetGroup } from "./target-groups";

export type { TypeTarget } from "./type-parents";

export type TypeRelations = {
  target: FactTarget;
  members: StoredDecl[];
  parents: FactTarget[];
};

export function sqlTypeRelations(
  db: IndexDb,
  targets: readonly TypeTarget[],
): TypeRelations[] {
  const grouped = new Map<string, TypeRelations & { target: TypeTarget }>();

  for (const target of targets) {
    grouped.set(targetKey(target.repo, target.symbol), {
      target,
      members: [],
      parents: [],
    });
  }

  const unique = [...grouped.values()];

  const rows = [
    ...selectedFactRows(
      db,
      unique.map(({ target }) => [target.repo, target.symbol]),
      "repo, symbol",
      `s.repo = f.repo
     AND f.parent_id = (SELECT id FROM fact_string WHERE value = s.symbol)
     AND f.role = 'decl' AND f.symbol IS NOT NULL`,
    ),
  ];

  const decode = createFactDecoder(db, rows);

  for (const row of rows) {
    requireTargetGroup(
      grouped,
      row.repo,
      row.parent,
    ).members.push({
      file: row.file,
      repo: row.repo,
      fact: decode(row),
    });
  }

  for (const row of sqlTypeParents(
    db,
    unique.map(({ target }) => target),
  )) {
    requireTargetGroup(
      grouped,
      row.target_repo,
      row.target_symbol,
    ).parents.push({ repo: row.repo, symbol: row.parent });
  }

  return unique;
}
