/** Одна пакетная подготовка объявлений для классификации, порядка и вывода. */
import { prefetchDeclarations } from "../../../store/index.ts";
import type { DeclRow, QuerySource, SearchHit } from "../../../types.ts";
import { indexedDeclaration } from "../shared/source.ts";

export function catalogDeclarations(
  src: QuerySource,
  hits: readonly SearchHit[],
): (hit: SearchHit) => DeclRow | undefined {
  prefetchDeclarations(
    src,
    hits.flatMap((hit) =>
      hit.symbol
        ? [{ file: hit.file, symbol: hit.symbol, repo: hit.repo }]
        : [],
    ),
  );

  return (hit) =>
    hit.symbol
      ? indexedDeclaration(src, {
          file: hit.file,
          symbol: hit.symbol,
          repo: hit.repo,
        })
      : undefined;
}
