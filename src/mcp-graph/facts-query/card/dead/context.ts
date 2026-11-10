/** Полный контекст страницы; размер ответа ограничивает общий слой доставки. */
import type { QuerySource } from "../../../types.ts";
import { freshCardSnippet } from "../shared/snippet.ts";
import { renderCardTemplate } from "../shared/template.ts";
import { columnOf, formatLoc } from "../shared/column.ts";
import { declarationEnd } from "../shared/source.ts";
import type { DeadArgs, DeadModel } from "./model.ts";
import { deadTemplate } from "./template.ts";
import type { RepoSection } from "../shared/repo.ts";

type DeadPage = {
  sites: readonly unknown[];
  summary: string;
  tail?: string;
};

export type DeadContext = {
  signatures: boolean;
  snippet: (site: Parameters<typeof freshCardSnippet>[1]) => string | undefined;
};

export function deadHeader(
  src: QuerySource,
  args: DeadArgs,
  model: DeadModel,
): string[] {
  const { prod, test } = model.counts;

  if (model.kind === "catalog") {
    return [
      `${args.file ? `dead ${args.file}` : "dead"}  ${prod}`,
      `dead prod ${prod} · test ${test}`,
      ...(model.uncertain
        ? [`uncertain ${model.uncertain} · possible usages exist`]
        : []),
    ];
  }

  const { of, declaration } = model;

  return [
    `${of.name}  ${formatLoc(
      of.file,
      of.line,
      columnOf(src, of),
      declarationEnd(src, declaration),
    )}${of.repo ? ` repo ${of.repo}` : ""}  ${prod + test > 0 ? "live" : model.possible.length ? "uncertain" : "dead"}`,
    `prod ${prod} · test ${test}`,
    ...(model.possible.length
      ? [`possible usages ${model.possible.length}`]
      : []),
  ];
}

export function renderDeadPage(
  src: QuerySource,
  page: DeadPage,
  header: string[],
  render: (context: DeadContext) => string[],
  possible: readonly RepoSection[] = [],
): string {
  const rows = render({
    signatures: true,
    snippet: (site) => freshCardSnippet(src, site),
  });

  return renderCardTemplate(deadTemplate, {
    header,
    selection: page.summary,
    rows,
    possible,
    continuation: page.tail,
  });
}
