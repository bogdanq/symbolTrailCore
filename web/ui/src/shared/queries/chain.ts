import { queryOptions } from "@tanstack/react-query";
import { fetchChainSlice, fetchDeclHead } from "@/api/chain/client";
import type { ChainRow, DeclHead } from "@/api/chain/types";
import type { ApiError } from "@/api/common/types";

export function chainSliceOptions(
  world: string,
  repo: string,
  enabled = true,
  range?: { file: string; start: number; end: number },
) {
  return queryOptions<ChainRow[], ApiError | Error>({
    queryKey: ["slices", "chain", world, repo, range],
    queryFn: () =>
      fetchChainSlice(
        world,
        repo,
        range,
      ),
    enabled: world !== "" && repo !== "" && enabled,
  });
}

export function declHeadOptions(
  world: string,
  repo: string,
  file: string,
  symbol: string,
  enabled = true,
) {
  return queryOptions<DeclHead, ApiError | Error>({
    queryKey: ["slices", "decl", world, repo, file, symbol],
    queryFn: () =>
      fetchDeclHead(
        world,
        repo,
        file,
        symbol,
      ),
    enabled:
      world !== "" && repo !== "" && file !== "" && symbol !== "" && enabled,
  });
}
