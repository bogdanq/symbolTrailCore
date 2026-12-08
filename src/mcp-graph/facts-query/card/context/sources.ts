/** Исходники потребителей и новые адреса привязок одной страницы. */
import type { DeclRow, FactSite, QuerySource } from "../../../types.ts";
import { asIndex } from "../../../load.ts";
import { graphForRow, isTestFile } from "../../shared.ts";
import { repoFileKey, type RepoSection } from "../shared/repo.ts";
import {
  prefetchDeclarations,
  type DeclarationAddress,
} from "../../../store/index.ts";
import { indexedDeclaration, sourceSections } from "../shared/source.ts";
import type { ContextModel } from "./model.ts";
import { byFileRank, fileRank } from "./selection.ts";

const selectedSourceRank = -1;

function declarationKey(address: DeclarationAddress): string {
  return JSON.stringify([address.repo, address.file, address.symbol]);
}

function parentAddresses(
  sites: readonly FactSite[],
): Map<string, DeclarationAddress> {
  const targets = new Map<string, DeclarationAddress>();

  for (const site of sites) {
    if (!site.parent) continue;

    const target = { file: site.file, symbol: site.parent, repo: site.repo };
    targets.set(declarationKey(target), target);
  }

  return targets;
}

export function contextSourceSections(
  src: QuerySource,
  model: ContextModel,
  places: readonly FactSite[],
  declaration: DeclRow | undefined,
): RepoSection[] {
  const parents = [...parentAddresses(places).values()];
  prefetchDeclarations(src, parents);

  const index = asIndex(src);
  const selected = declaration && repoFileKey(declaration);

  const rank = (file: Pick<FactSite, "file" | "repo">) => {
    const key = repoFileKey(file);

    if (selected === key)
      return isTestFile(graphForRow(index, file), file.file)
        ? fileRank.test
        : selectedSourceRank;

    if (
      !model.files.has(key) &&
      isTestFile(graphForRow(index, file), file.file)
    )
      return fileRank.test;

    return byFileRank(model.files, file);
  };

  const rows = parents.map((parent) => indexedDeclaration(src, parent));

  return sourceSections(
    src,
    [declaration, ...rows],
    {
      includeDeclaration: declaration,
      callSites: places,
      rankDeclaration: rank,
      rankFile: rank,
    },
  );
}
