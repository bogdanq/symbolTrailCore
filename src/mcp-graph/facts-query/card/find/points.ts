/** Подготовка объявлений и секций снимков для поисковой карточки. */
import {
  prefetchDeclarations,
  type DeclarationAddress,
} from "../../../store/index.ts";
import type { QuerySource, SearchHit } from "../../../types.ts";
import { groupsByRepo, type RepoSection } from "../shared/repo.ts";
import { printNamedHits } from "./points/named.ts";
import { printFindHits } from "./points/usage.ts";

export function findPointSections(
  src: QuerySource,
  hits: SearchHit[],
  keepNames: boolean,
): RepoSection[] {
  const targets: DeclarationAddress[] = [];

  for (const hit of hits) {
    if (hit.role === "decl" && hit.symbol) {
      targets.push({ file: hit.file, symbol: hit.symbol, repo: hit.repo });
    }
  }

  prefetchDeclarations(src, targets);

  return groupsByRepo(hits).map((group) => ({
    repo: group.repo,
    lines: keepNames
      ? printNamedHits(
          src,
          group.items,
          group.repo ? 0 : 1,
        )
      : printFindHits(
          src,
          group.items,
          group.repo ? 0 : 1,
        ),
  }));
}
