/** Выбор строк секций до группировки по репозиториям. */
import type { QuerySource } from "../../../types.ts";
import { cachedModel } from "../../model-cache.ts";
import { limitOf } from "../shared/limits.ts";
import {
  cardSelectionSummary,
  selectCardPage,
} from "../shared/continuation.ts";
import { areaSlice } from "./area.ts";
import type { AreaRow, MapArea } from "./model.ts";
import type { MapArgs } from "./args.ts";
import { mapScope, type MapMore, type MapSection } from "./more.ts";
import { withDeclarationRanges } from "./ranges.ts";

export function areaPages(
  src: QuerySource,
  selection: MapArea,
  args: MapArgs,
  more: MapMore,
) {
  const { area, repo } = selection;

  const slice = cachedModel(
    src,
    "map",
    { prefix: area, repo },
    () =>
      areaSlice(
        src,
        area,
        repo,
      ),
  );

  const configs: { name: MapSection; rows: AreaRow[]; cap: number }[] = [
    {
      name: "doors",
      rows: slice.doors.map((door) => ({
        repo: door.repo,
        symbol: door.symbol,
        text: `${door.name}   ${door.file}:${door.line}   fanIn ${door.fanIn}`,
        declaration: door,
      })),
      cap: limitOf(src, "MAP_DOORS"),
    },
    {
      name: "neighbors",
      rows: slice.neighbors,
      cap: limitOf(src, "MAP_NEIGHBORS"),
    },
    { name: "inside", rows: slice.inside, cap: limitOf(src, "MAP_INSIDE") },
    { name: "hotspot", rows: slice.hotspot, cap: limitOf(src, "MAP_HOTSPOT") },
  ];

  const sections = configs
    .filter(({ name }) => !more.section || more.section === name)
    .map(({ name, rows, cap }) => {
      const page = selectCardPage(
        src,
        "map",
        args,
        rows,
        more.all || more.section ? Infinity : cap,
        mapScope(name, area),
        more.cursor,
      );

      page.summary = cardSelectionSummary(
        rows,
        page.start,
        page.sites.length,
        name,
      );

      page.sites = withDeclarationRanges(src, page.sites);

      return { name, rows, page };
    });

  return { sections, first: slice.doors[0] };
}
