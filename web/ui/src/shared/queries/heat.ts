import { queryOptions } from "@tanstack/react-query";
import type { ApiError } from "@/api/common/types";
import { fetchHeatSlice } from "@/api/heat/client";
import type { HeatRow } from "@/api/heat/types";

export function heatSliceOptions(
  world: string,
  repo: string,
  prefix: string,
  enabled = true,
) {
  return queryOptions<HeatRow[], ApiError | Error>({
    queryKey: ["slices", "heat", world, repo, prefix],
    queryFn: () =>
      fetchHeatSlice(
        world,
        repo,
        prefix,
      ),
    enabled: world !== "" && repo !== "" && enabled,
  });
}
