/** Единое преобразование nullable SQL-подписи в необязательное поле карточки. */
import type { LibCard } from "../code-index/fact-graph";

export type LibraryCardSqlRow = {
  pkg: string;
  name: string;
  signature: string | null;
  version: string | null;
  symbol: string | null;
};

/** Один порядок полей для точных и возможных библиотечных связей. */
export function libraryIdentityParameters(card: LibCard): string[] {
  return [
    card.pkg,
    card.name,
    card.signature ?? "",
    card.version ?? "",
    card.symbol ?? "",
  ];
}

/** Подтверждённый symbol объединяет перегрузки; без него цели различает подпись. */
export function libraryIdentityMatch(alias: "l" | "candidate_lib"): string {
  return `${alias}.pkg = ? AND ${alias}.name = ?
    AND (COALESCE(${alias}.symbol, '') != ''
      OR COALESCE(${alias}.signature, '') = ?)
    AND COALESCE(${alias}.version, '') = ?
    AND COALESCE(${alias}.symbol, '') = ?`;
}

export function libraryCardFromRow(row: LibraryCardSqlRow): LibCard {
  return {
    pkg: row.pkg,
    name: row.name,
    ...(row.signature != null ? { signature: row.signature } : {}),
    ...(row.version != null ? { version: row.version } : {}),
    ...(row.symbol != null ? { symbol: row.symbol } : {}),
  };
}
