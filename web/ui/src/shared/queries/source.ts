import { queryOptions } from "@tanstack/react-query";
import type { ApiError } from "@/api/common/types";
import { fetchSourceSlice } from "@/api/source/client";
import type { SourceSlice, SourceSliceOpts } from "@/api/source/types";

export function sourceSliceOptions(
  world: string,
  repo: string,
  file: string,
  opts: SourceSliceOpts,
  enabled = true,
) {
  return queryOptions<SourceSlice, ApiError | Error>({
    queryKey: [
      "slices",
      "source",
      world,
      repo,
      file,
      opts.span ?? "",
      opts.line ?? null,
      opts.start ?? null,
      opts.count ?? null,
    ],
    queryFn: () =>
      fetchSourceSlice(
        world,
        repo,
        file,
        opts,
      ),
    enabled: world !== "" && repo !== "" && file !== "" && enabled,
  });
}
