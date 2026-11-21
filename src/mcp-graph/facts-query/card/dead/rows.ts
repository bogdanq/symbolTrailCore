/** Заголовки и группировка dead сохраняют смысл счётчиков и адреса выбранных мест. */
import { asIndex } from "../../../load.ts";
import { absOf } from "../../../point.ts";
import { identColumn } from "../../../snippet.ts";
import type { QuerySource } from "../../../types.ts";
import { graphForRow } from "../../shared.ts";
import {
  columnOf,
  printSiteList,
  siteLoc,
  type HoistKey,
  type SitePrint,
} from "../shared/index.ts";
import { declarationEnd } from "../shared/source.ts";
import { catalogDeclarations } from "./declarations.ts";
import { DEAD_KIND, DEAD_UNCERTAINTY, type DeadHit } from "./types.ts";

export function printDeadCatalog(src: QuerySource, hits: DeadHit[]): string[] {
  const declarationOf = catalogDeclarations(src, hits);

  const rows = hits.map((hit) =>
    catalogPlace(
      src,
      hit,
      declarationOf,
    ),
  );

  return printSiteList(rows, {
    hoist: ["role"],
    pad: 1,
    mergeSnippet: true,
    collapseSame: true,
    fileLine: (file) => file,
    one: (site) => [`${siteLoc(site)} ${site.single ?? ""}`.trimEnd()],
    leaf: (site, up: ReadonlySet<HoistKey>) => {
      const role = up.has("role") ? "" : `${site.role} `;
      const mark = site.mark ? ` ${site.mark}` : "";

      return `${role}${site.name}${mark}`.trim();
    },
  });
}

function catalogPlace(
  src: QuerySource,
  hit: DeadHit,
  declarationOf: ReturnType<typeof catalogDeclarations>,
): SitePrint {
  const declaration = declarationOf(hit);

  const column = declaration
    ? (identColumn(
        absOf(graphForRow(asIndex(src), hit).fileMap, hit.file),
        declaration.fact.span_start,
        hit.role === DEAD_KIND.export ? declaration.fact.name : hit.name,
        hit.line,
      ) ?? columnOf(src, hit))
    : columnOf(src, hit);

  const range =
    column == null &&
    declaration?.fact.span_start != null &&
    declaration.fact.span_end != null
      ? `@${declaration.fact.span_start}-${declaration.fact.span_end}`
      : undefined;

  const mark =
    [
      range,
      hit.reason,
      hit.uncertainty === DEAD_UNCERTAINTY.entryPoint
        ? "uncertain · possible entry point"
        : hit.uncertainty === DEAD_UNCERTAINTY.exportResolution
          ? "uncertain · unresolved export"
          : undefined,
      hit.possibleUsageCount
        ? `uncertain · possible ${hit.possibleUsageCount}`
        : undefined,
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  return {
    repo: hit.repo,
    file: hit.file,
    line: hit.line,
    endLine: declaration && declarationEnd(src, declaration),
    column,
    occurrence: declaration?.fact.span_start,
    role: hit.role,
    name: hit.name,
    mark,
    single: `${hit.role} ${hit.name}${mark ? ` ${mark}` : ""}`,
  };
}
