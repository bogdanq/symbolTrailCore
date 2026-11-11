/** Полный контекст страницы; размер ответа ограничивает общий слой доставки. */
import type { QuerySource } from "../../../types.ts";
import { freshCardSnippet } from "../shared/snippet.ts";
import { renderCardTemplate } from "../shared/template.ts";
import type { DeadArgs, DeadModel } from "./model.ts";
import { deadTemplate } from "./template.ts";

type DeadPage = {
  sites: readonly unknown[];
  summary: string;
  tail?: string;
};

export type DeadContext = {
  signatures: boolean;
  snippet: (site: Parameters<typeof freshCardSnippet>[1]) => string | undefined;
};

export function deadHeader(args: DeadArgs, model: DeadModel): string[] {
  const { prod, test } = model.counts;

  return [
    `dead ${args.src}  ${prod}`,
    `dead prod ${prod} · test ${test}`,
    ...(model.uncertain
      ? [`uncertain ${model.uncertain} · possible usages exist`]
      : []),
  ];
}

export function renderDeadPage(
  src: QuerySource,
  page: DeadPage,
  header: string[],
  render: (context: DeadContext) => string[],
): string {
  const rows = render({
    signatures: true,
    snippet: (site) => freshCardSnippet(src, site),
  });

  return renderCardTemplate(deadTemplate, {
    header,
    selection: page.summary,
    rows,
    continuation: page.tail,
  });
}
