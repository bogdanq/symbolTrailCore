/** Полный diff и контекст review; размер ответа ограничивает общий слой доставки. */
import type { QuerySource } from "../../../types.ts";
import { callBindingSections } from "../shared/call-binding.ts";
import { freshCardSnippet, parentLabel } from "../shared/snippet.ts";
import type { RepoSection } from "../shared/repo.ts";
import { renderCardTemplate } from "../shared/template.ts";
import {
  parentDeclaration,
  sourceSections,
  sourceCovered,
} from "../shared/source.ts";
import { marker } from "./marker.ts";
import type { ReviewContext } from "./marker-sites.ts";
import { reviewOmissions } from "./omissions.ts";
import type { ReviewSelection } from "./selection.ts";
import { reviewTemplate } from "./template.ts";

function markers(
  src: QuerySource,
  selection: ReviewSelection,
  context: ReviewContext,
): RepoSection[] {
  return selection.groups.flatMap((group, index) =>
    marker(
      src,
      {
        file: group.file,
        fact: group.fact,
        repo: group.repo,
        reference: `target ${index + 1}`,
      },
      group.sites,
      context,
    ),
  );
}

export function renderReview(
  src: QuerySource,
  selection: ReviewSelection,
): string {
  const omissions = reviewOmissions();

  const sites = selection.groups.flatMap((group) => group.sites);

  const sources = sourceSections(
    src,
    sites.map((site) => parentDeclaration(src, site)),
    {
      exclude: selection.contains,
      omitted: omissions.add,
    },
  );

  const sections = markers(
    src,
    selection,
    {
      parent: (site) => parentLabel(src, site),
      snippet: (site) =>
        sourceCovered(site) ? undefined : freshCardSnippet(src, site),
    },
  );

  const bindings = callBindingSections(
    src,
    sites.filter(
      (site) =>
        !site.binding ||
        !selection.contains({
          ...site.binding,
          repo: site.binding.repo ?? site.repo,
        }),
    ),
    {
      known: selection.groups.map((group) => ({
        file: group.file,
        symbol: group.fact.symbol,
        repo: group.repo,
      })),
    },
  );

  return renderCardTemplate(reviewTemplate, {
    raw: selection.raw,
    markers: sections,
    bindings,
    sources,
    omissions: omissions.summary(),
  });
}
