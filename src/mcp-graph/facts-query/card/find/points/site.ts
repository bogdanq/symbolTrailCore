/** Общие координаты точки: декларация разрешается один раз на строку. */
import type { Fact } from "../../../../../code-index/fact-graph";
import { asIndex } from "../../../../load";
import { absOf } from "../../../../point";
import { identColumn } from "../../../../snippet";
import type { QuerySource, SearchHit } from "../../../../types";
import { graphForRow } from "../../../shared";
import { columnOf, type SitePrint } from "../../shared";
import { libSourceText } from "../../shared/lines.ts";
import { declarationEnd, indexedDeclaration } from "../../shared/source";

function pointColumn(
  src: QuerySource,
  hit: SearchHit,
  declaration?: Fact,
): number | undefined {
  if (declaration) {
    const graph = graphForRow(asIndex(src), hit);

    const column = identColumn(
      absOf(graph.fileMap, hit.file),
      declaration.span_start,
      hit.name,
      hit.line,
    );

    if (column != null) return column;
  }

  return columnOf(src, hit);
}

/** При недоступном текущем тексте диапазон сохраняет различимость индексных мест. */
function pointMark(
  hit: SearchHit,
  column: number | undefined,
  declaration?: Fact,
): string | undefined {
  if (column != null) return undefined;

  const start = hit.call_start ?? hit.name_start ?? declaration?.span_start;
  const end = hit.call_end ?? hit.name_end ?? declaration?.span_end;

  return start != null && end != null ? `@${start}-${end}` : undefined;
}

export function pointSite(src: QuerySource, hit: SearchHit): SitePrint {
  const declaration =
    hit.role === "decl" && hit.symbol
      ? indexedDeclaration(src, {
          file: hit.file,
          symbol: hit.symbol,
          repo: hit.repo,
        })
      : undefined;

  const column = pointColumn(
    src,
    hit,
    declaration?.fact,
  );

  const mark = pointMark(
    hit,
    column,
    declaration?.fact,
  );

  const source = libSourceText(hit);
  const role = hit.referenceKind === "property-key" ? "key" : hit.role;

  return {
    ...(hit.repo ? { repo: hit.repo } : {}),
    file: hit.file,
    line: hit.line,
    endLine: declaration && declarationEnd(src, declaration),
    ...(column != null ? { column } : {}),
    role,
    name: hit.name,
    occurrence: hit.call_start ?? hit.name_start,
    ...(source ? { source } : {}),
    ...(mark ? { range: mark } : {}),
    single: `${role} ${hit.name}${mark ? ` ${mark}` : ""}${source ? `  ${source}` : ""}`,
  };
}
