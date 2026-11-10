/** Полный контекст форм; размер ответа ограничивает общий слой доставки. */
import type { QuerySource } from "../../../types.ts";
import { repoSectionLines } from "../shared/repo.ts";
import { freshCardSnippet } from "../shared/snippet.ts";
import { formSections } from "./sections.ts";
import type { loadShapePage } from "./page.ts";
import type { ShapeArgs } from "./args.ts";
import { renderCardTemplate } from "../shared/template.ts";
import { shapeTemplate } from "./template.ts";

type ShapePage = ReturnType<typeof loadShapePage>;

export function renderShapePage(
  src: QuerySource,
  page: ShapePage,
  args: ShapeArgs,
): string {
  const sections = formSections(
    src,
    page.sections,
    {
      snippet: (site) => freshCardSnippet(src, site),
    },
  );

  return renderCardTemplate(shapeTemplate, {
    args,
    total: page.total,
    files: page.files,
    selection: page.summary,
    coverage: page.coverage,
    formSummaries: !page.scoped
      ? page.sections.map((section) => section.summary)
      : [],
    forms: repoSectionLines(sections),
    continuation: page.tail,
  });
}
