import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { fetchGraph, fetchNode } from "@/api/graph/client";
import type { GraphPage, GraphQuery } from "@/api/graph/types";
import { useQueryRetry } from "./use-query-retry";

const EMPTY_GRAPH: GraphPage = {
  nodes: [],
  edges: [],
  heat: [],
  layout: "graph",
  totalNodes: 0,
  totalEdges: 0,
  cycles: 0,
};

export function useGraphSlice(
  world: string,
  options: GraphQuery,
  enabled: boolean,
) {
  const query = useQuery({
    queryKey: ["slices", "graph", world, options],
    queryFn: ({ signal }) =>
      fetchGraph(
        world,
        options,
        signal,
      ),
    gcTime: 30_000,
    enabled: world !== "" && enabled,
  });

  const onRetry = useQueryRetry(query);
  const graph = query.data ?? EMPTY_GRAPH;

  return useMemo(
    () => ({ ...graph, status: query.status, error: query.error, onRetry }),
    [graph, query.status, query.error, onRetry],
  );
}

export function useNodeDetail(
  world: string,
  repo: string,
  id: string,
  enabled: boolean,
  prefix?: string,
) {
  return useQuery({
    queryKey: [
      "slices",
      "node",
      world,
      repo,
      id,
      ...(id.startsWith("dir/") ? [prefix ?? ""] : []),
    ],
    queryFn: () =>
      fetchNode(
        world,
        repo,
        id,
        prefix,
      ),
    enabled: world !== "" && repo !== "" && id !== "" && enabled,
  });
}
