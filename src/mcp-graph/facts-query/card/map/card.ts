/** Форматирование секций map и переходов к объявлениям. */
import type { QuerySource } from "../../../types.ts";
import { repoSectionLines } from "../shared/repo.ts";
import { nextCallers } from "../shared/continuation.ts";
import type { Door, MapArea } from "./model.ts";
import type { MapArgs } from "./args.ts";
import type { AlsoFolder } from "./query.ts";
import { sectionLines } from "./sections.ts";
import { selectionCoverage } from "../shared/continuation.ts";
import { parseMapMore } from "./more.ts";
import { areaPages } from "./page.ts";
import { renderCardTemplate } from "../shared/template.ts";
import { mapTemplate } from "./template.ts";

function nextLine(door: Door): string {
  return nextCallers(
    door.file,
    door.exactSelector ? door.symbol! : door.name,
    door.line,
    undefined,
    door.repo,
    door.lineSelector,
  );
}

export function printArea(
  src: QuerySource,
  selection: MapArea,
  args: MapArgs,
  extra?: { from?: string; also?: AlsoFolder },
): string {
  const { area, repo } = selection;
  const more = parseMapMore(args.more);

  const { sections, first } = areaPages(
    src,
    selection,
    args,
    more,
  );

  const body = repoSectionLines(
    sections.flatMap(({ name, rows, page }) =>
      sectionLines(
        name,
        rows,
        page,
        repo,
      ),
    ),
    false,
    repo,
  );

  if (body[body.length - 1] === "") body.pop();

  return renderCardTemplate(mapTemplate, {
    kind: more.section ? "section" : "overview",
    area,
    repo,
    from: extra?.from,
    also: extra?.also,
    coverage: more.section
      ? undefined
      : selectionCoverage(sections.map(({ page }) => page)),
    summaries: sections
      .filter(({ rows }) => rows.length || more.section)
      .map(({ page }) => page.summary),
    body,
    open: first && !more.section ? nextLine(first) : undefined,
    tails: sections.flatMap(({ page }) => (page.tail ? [page.tail] : [])),
  });
}
