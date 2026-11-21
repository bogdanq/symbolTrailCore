import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { fetchFileEdgeNames } from "@/api/files/client";
import type { EdgeCardModel } from "../types/edges";
import { edgeNameModels } from "../utils/edge-model";

export function useEdgeNames({
  world,
  direction,
  edge,
}: EdgeCardModel["namesSource"]) {
  const query = useInfiniteQuery({
    queryKey: ["slices", "file-edge-names", world, direction, edge],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      fetchFileEdgeNames(
        world,
        edge.id,
        pageParam,
      ),
    getNextPageParam: (page) => page.nextCursor,
    initialData: {
      pages: [{ items: edge.names, nextCursor: edge.namesCursor }],
      pageParams: [null],
    },
    enabled: false,
    staleTime: Infinity,
    retry: false,
  });

  const names = useMemo(
    () =>
      edgeNameModels(
        world,
        direction,
        edge,
        query.data.pages.flatMap((page) => page.items),
      ),
    [world, direction, edge, query.data],
  );

  const onMore = useCallback(() => {
    if (!query.hasNextPage || query.isFetchingNextPage) return;

    void query.fetchNextPage({ cancelRefetch: false });
  }, [query.fetchNextPage, query.hasNextPage, query.isFetchingNextPage]);

  return {
    names,
    onMore,
    hasMore: query.hasNextPage,
    pending: query.isFetchingNextPage,
    error: query.error,
  };
}
