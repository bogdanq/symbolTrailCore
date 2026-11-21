/** Диапазоны добавляются только выбранным объявлениям, не всей модели области. */
import type { QuerySource } from "../../../types.ts";
import { prefetchDeclarations } from "../../../store/index.ts";
import {
  declarationEnd,
  indexedDeclaration,
  withCardSources,
} from "../shared/source.ts";
import type { AreaRow } from "./model.ts";

export function withDeclarationRanges(
  src: QuerySource,
  rows: readonly AreaRow[],
): AreaRow[] {
  return withCardSources(() => {
    const targets = rows.flatMap(({ declaration }) =>
      declaration?.symbol
        ? [
            {
              file: declaration.file,
              symbol: declaration.symbol,
              repo: declaration.repo,
            },
          ]
        : [],
    );

    prefetchDeclarations(src, targets);

    return rows.map((row) => {
      const target = row.declaration;

      if (!target?.symbol) return row;

      const declaration = indexedDeclaration(src, {
        file: target.file,
        symbol: target.symbol,
        repo: target.repo,
      });

      if (
        !declaration ||
        declaration.fact.name !== target.name ||
        declaration.fact.line !== target.line
      )
        return row;

      return {
        ...row,
        declaration: {
          ...target,
          endLine: declarationEnd(src, declaration),
        },
      };
    });
  });
}
