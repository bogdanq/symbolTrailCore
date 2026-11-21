/** Экспортная позиция обозначает самое узкое объявление, а не его родителя. */
import type { ExportSite } from "../../file-graph/types";
import type { Fact } from "../model/types";

export function exportDeclaration(
  facts: readonly Fact[],
  site: Pick<ExportSite, "line" | "offset">,
): Fact | undefined {
  if (site.offset == null) return undefined;

  let selected: Fact | undefined;
  let width = Infinity;
  let ambiguous = false;

  for (const fact of facts) {
    if (fact.role !== "decl" || fact.declKind === "parameter") continue;

    if (
      fact.span_start == null ||
      fact.span_end == null ||
      site.offset < fact.span_start ||
      site.offset >= fact.span_end
    )
      continue;

    const nextWidth = fact.span_end - fact.span_start;

    if (nextWidth < width) {
      selected = fact;
      width = nextWidth;
      ambiguous = false;
    }

    else if (nextWidth === width && selected?.symbol !== fact.symbol)
      ambiguous = true;
  }

  return ambiguous ? undefined : selected;
}
