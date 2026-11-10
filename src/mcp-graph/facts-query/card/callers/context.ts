/** Полная логическая страница; общий слой доставки делит её на ограниченные ответы. */
import type { QuerySource } from "../../../types";
import { freshCardSnippet } from "../shared/snippet.ts";
import { repoFileKey, type RepoSection } from "../shared/repo";
import { renderCardTemplate } from "../shared/template.ts";
import { usageSections } from "../shared/usage";
import type { UsageContext } from "../shared/usage/rows";
import { callerMetadata } from "./metadata";
import type { CallerModel } from "./model";
import type { loadCallerPage } from "./page";
import { callerSourceSections } from "./sources.ts";
import { callersSymbolTemplate, type CallerHeading } from "./template.ts";
import {
  candidateSections,
  possibleUsageSections,
} from "../shared/candidates.ts";

type CallerPage = ReturnType<typeof loadCallerPage>;

function snippetContext(src: QuerySource): UsageContext {
  return {
    signatures: true,
    snippet: (site) => freshCardSnippet(src, site),
  };
}

function callerUsageSections(
  src: QuerySource,
  model: CallerModel,
  page: CallerPage,
  context: UsageContext,
): RepoSection[] {
  return usageSections(
    src,
    {
      calls: page.placeCalls,
      others: page.placeOthers,
      tests: page.placeTests,
    },
    {
      symbol: model.of.name,
      fileCount: (file, shown, repo) =>
        model.byFileCalls.get(repoFileKey({ file, repo })) ?? shown,
      testCall: page.placeTests.filter((site) => site.role === "call").length,
      context,
    },
  );
}

export function renderCallerPage(
  src: QuerySource,
  model: CallerModel,
  page: CallerPage,
  heading: CallerHeading,
): string {
  const sources = callerSourceSections(
    src,
    model.of,
    page.places,
  );

  const metadata = callerMetadata(
    src,
    model,
    page.places,
  );

  const usage = callerUsageSections(
    src,
    model,
    page,
    snippetContext(src),
  );

  return renderCardTemplate(callersSymbolTemplate, {
    ...heading,
    summary: page.summary,
    notes: page.notes,
    metadataLines: metadata.lines,
    usage,
    candidates: candidateSections(src, model.choices ? [model.choices] : []),
    possible: possibleUsageSections(
      src,
      page.possible,
      { label: "callers", total: page.possibleTotal },
    ),
    sources,
    metadataSections: metadata.sections,
    repo: model.of.repo,
    tail: page.tail,
  });
}
