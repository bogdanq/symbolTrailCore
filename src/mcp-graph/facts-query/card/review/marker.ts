/** Форматирование внешних мест использования изменённого объявления. */
import type { Fact } from "../../../../code-index/fact-graph";
import { asIndex } from "../../../load.ts";
import type { FactSite, QuerySource } from "../../../types.ts";
import { graphForRow } from "../../shared.ts";
import {
  columnOf,
  formatLoc,
  groupsByRepo,
  type RepoSection,
} from "../shared/index.ts";
import { declarationEnd } from "../shared/source.ts";
import { pushFiles, type ReviewContext } from "./marker-sites.ts";

type MarkerTarget = {
  file: string;
  fact: Fact;
  repo?: string;
  reference: `target ${number}`;
};

export function marker(
  src: QuerySource,
  target: MarkerTarget,
  sites: FactSite[],
  context: ReviewContext,
): RepoSection[] {
  const { file, fact, repo, reference } = target;
  const ownerRepo = graphForRow(asIndex(src), target).repo;
  const buckets = groupsByRepo(sites);

  const own = buckets.find((bucket) => bucket.repo === ownerRepo);

  const crossRepo = buckets.length > (own ? 1 : 0);

  const head = `${fact.name}  ${formatLoc(
    file,
    fact.line,
    columnOf(src, { file, line: fact.line, name: fact.name, repo }),
    declarationEnd(src, { file, fact, repo }),
  )}${crossRepo ? ` [${reference}]` : ""}`;

  const sections = buckets.map((bucket) => {
    const lines = [bucket.repo === ownerRepo ? head : `uses ${reference}`];

    pushFiles(
      lines,
      src,
      fact,
      bucket.items,
      "",
      Boolean(bucket.repo),
      context,
    );

    return { repo: bucket.repo, lines };
  });

  if (crossRepo && !own) {
    sections.unshift({ repo: ownerRepo, lines: [head] });
  }

  return sections;
}
