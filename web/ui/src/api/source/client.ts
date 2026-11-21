import { readItem } from "@/api/common/pages";
import { getJson } from "@/api/common/request";
import { queryUrl } from "@/api/common/url";
import { isSourceSlice } from "@/api/source/handlers";
import type { SourceSliceOpts, SourceSlice } from "@/api/source/types";

export async function fetchSourceSlice(
  world: string,
  repo: string,
  file: string,
  opts: SourceSliceOpts,
): Promise<SourceSlice> {
  const params = new URLSearchParams();
  params.set("repo", repo);
  params.set("file", file);

  if (opts.start !== undefined) params.set("start", String(opts.start));

  if (opts.count !== undefined) params.set("count", String(opts.count));

  if (opts.span === "full") {
    params.set("span", "full");
  }

  if (opts.line != null) {
    params.set("line", String(opts.line));
  }

  const body = await getJson(
    queryUrl(
      world,
      "source",
      params,
    ),
  );

  return readItem(body, isSourceSlice);
}
