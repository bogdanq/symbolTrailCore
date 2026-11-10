import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import type { FileEdgeDirection } from "@/api/files/types";
import { usePageRecovery } from "@/shared/hooks/use-page-recovery";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import { fileEdgesOptions } from "@/shared/queries/files";
import { pageNumberOf } from "@/shared/utils/pagination";
import { withPage } from "@/shared/utils/table-query";
import type { EdgePageModel } from "../types/edges";
import { edgeModels } from "../utils/edge-model";

const EDGE_PAGE_SIZE = 50;

export function useFileEdges(
  world: string,
  repo: string,
  file: string,
  enabled: boolean,
) {
  const importers = useEdgePage(
    world,
    repo,
    file,
    "in",
    enabled,
  );

  const targets = useEdgePage(
    world,
    repo,
    file,
    "out",
    enabled,
  );

  return { importers, targets };
}

function useEdgePage(
  world: string,
  repo: string,
  file: string,
  direction: FileEdgeDirection,
  enabled: boolean,
): EdgePageModel {
  const [search, setSearch] = useSearchParams();
  const pageKey = `${direction}Page`;
  const page = pageNumberOf(search.get(pageKey));

  const query = useQuery(
    fileEdgesOptions(
      world,
      {
        repo,
        file,
        direction,
        page,
        pageSize: EDGE_PAGE_SIZE,
      },
      enabled,
    ),
  );

  const recovering = usePageRecovery(query, pageKey);
  const onRetry = useQueryRetry(query);

  const onPage = useCallback(
    (next: number) => {
      setSearch((previous) =>
        withPage(
          previous,
          pageKey,
          next,
        ),
      );
    },
    [pageKey, setSearch],
  );

  const list = useMemo(
    () =>
      edgeModels(
        world,
        repo,
        direction,
        query.data?.items ?? [],
      ),
    [world, repo, direction, query.data],
  );

  return {
    status:
      recovering || query.status === "pending"
        ? "pending"
        : query.status === "error"
          ? "error"
          : query.data.total === 0
            ? "empty"
            : "ready",
    error: query.error,
    onRetry,
    list,
    total: query.data?.total,
    page,
    pageSize: EDGE_PAGE_SIZE,
    onPage,
  };
}
