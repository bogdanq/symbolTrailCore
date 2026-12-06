import { useQueries, useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { fetchRepoSlices } from "@/api/repos/client";
import type { WorldCatalogRow } from "@/api/worlds/types";
import { usePageRecovery } from "@/shared/hooks/use-page-recovery";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import { worldCatalogOptions } from "@/shared/queries/worlds";
import { pageNumberOf } from "@/shared/utils/pagination";
import { CATALOG_PAGE_SIZE } from "../constants/search";

const NO_WORLDS: WorldCatalogRow[] = [];

export function useCatalogBoard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = pageNumberOf(searchParams.get("catalogPage"));

  const catalog = useQuery(
    worldCatalogOptions({
      page,
      pageSize: CATALOG_PAGE_SIZE,
      sort: "name",
      dir: "asc",
    }),
  );

  const recovering = usePageRecovery(catalog, "catalogPage");

  const rows =
    catalog.status === "success" && !recovering
      ? catalog.data.items
      : NO_WORLDS;

  const repoResults = useQueries({
    queries: rows.map((world) => ({
      queryKey: ["slices", "repos", world.name],
      queryFn: () => fetchRepoSlices(world.name),
      enabled: world.error === null,
    })),
  });

  const go = useCallback(
    (next: number) => {
      const params = new URLSearchParams(searchParams);

      if (next <= 0) {
        params.delete("catalogPage");
      }

      else {
        params.set("catalogPage", String(next));
      }

      setSearchParams(params);
    },
    [searchParams, setSearchParams],
  );

  const retry = useQueryRetry(catalog);

  return { catalog, repoResults, go, retry, recovering };
}
