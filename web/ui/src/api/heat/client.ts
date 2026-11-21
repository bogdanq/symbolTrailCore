import { readList } from "@/api/common/pages";
import { getJson } from "@/api/common/request";
import { queryUrl } from "@/api/common/url";
import { isHeatRow } from "@/api/heat/handlers";
import type { HeatRow } from "@/api/heat/types";

export async function fetchHeatSlice(
  world: string,
  repo: string,
  prefix: string,
): Promise<HeatRow[]> {
  const params = new URLSearchParams();
  params.set("repo", repo);
  params.set("prefix", prefix);

  const body = await getJson(
    queryUrl(
      world,
      "heat",
      params,
    ),
  );

  return readList(body, isHeatRow);
}
