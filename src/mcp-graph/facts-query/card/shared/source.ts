/** Проверенные исходники и диапазоны одной логической карточки. */
import type { DeclRow, QuerySource } from "../../../types.ts";
import type { RepoSection } from "./repo.ts";
import { collectSources, type SourceOptions } from "./source/collection.ts";
import { renderSourceSections } from "./source/sections.ts";

export {
  indexedDeclaration,
  parentDeclaration,
  sourceCovered,
  withCardSources,
  withIsolatedCardSources,
} from "./source/context.ts";

export { declarationEnd, declarationSignature } from "./source/declaration.ts";
export type { SourceOptions } from "./source/collection.ts";

/** Диапазоны одного файла разделяют заголовок; физические строки остаются отдельными. */
export function sourceSections(
  src: QuerySource,
  rows: readonly (DeclRow | undefined)[],
  options: SourceOptions = {},
): RepoSection[] {
  return renderSourceSections(
    collectSources(
      src,
      rows,
      options,
    ),
  );
}
