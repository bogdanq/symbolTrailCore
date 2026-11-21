/** Полная логическая страница; общий слой доставки делит её на ограниченные ответы. */
import type { DeclRow, QuerySource } from "../../../types.ts";
import { groupsByRepo } from "../shared/index.ts";
import { pageSnippets } from "../shared/snippet.ts";
import { renderCardTemplate } from "../shared/template.ts";
import { printDefinitions } from "./definitions.ts";
import type { CalleesModel } from "./model.ts";
import type { loadCalleesPage } from "./page.ts";
import { printCallees } from "./places.ts";
import { calleeSourceSections } from "./sources.ts";
import { candidateSections } from "../shared/candidates.ts";
import {
  calleesTemplate,
  calleesPageProfiles,
  type CalleesHeading,
} from "./template.ts";

type CalleesPage = ReturnType<typeof loadCalleesPage>;

export function renderCalleesPage(
  src: QuerySource,
  model: CalleesModel,
  page: CalleesPage,
  declaration: DeclRow | undefined,
  heading: CalleesHeading,
): string {
  const sources = calleeSourceSections(
    src,
    model.of,
    page,
    declaration,
  );

  const profile =
    page.start === 0
      ? calleesPageProfiles.initial
      : calleesPageProfiles.continuation;

  const sites = page.start === 0 ? pageSnippets(src, page.sites) : page.sites;

  const calls = groupsByRepo(sites).map((bucket) => ({
    repo: bucket.repo,
    lines: printCallees(
      src,
      bucket.items,
      Boolean(bucket.repo),
      profile.context,
    ),
  }));

  return renderCardTemplate(calleesTemplate, {
    ...heading,
    total: page.total,
    summary: page.summary,
    definitionsTotal: page.definitions.total,
    newDefinitions: page.definitions.fresh.length,
    calls,
    candidates: candidateSections(src, page.sites),
    definitions: printDefinitions(src, page.definitions.fresh),
    sources,
    repo: model.of.repo,
    tail: page.tail,
  });
}
