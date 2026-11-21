import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { usePageRecovery } from "@/shared/hooks/use-page-recovery";
import { worldCatalogOptions } from "@/shared/queries/worlds";
import type { PageModel } from "@/shared/types/page";
import type { PagerModel } from "@/shared/types/table";
import { DEFAULT_PAGE_SIZE, pageNumberOf } from "@/shared/utils/pagination";
import { withPage } from "@/shared/utils/table-query";
import { catalogCard } from "../utils/worlds";
import type { WorldCardModel } from "../utils/worlds";

type WorldsBody = {
  cards: readonly WorldCardModel[];
  empty: boolean;
  pager: PagerModel;
};

export function useWorldsPage(): PageModel<WorldsBody> {
  const [search, setSearch] = useSearchParams();
  const page = pageNumberOf(search.get("page"));

  const catalog = useQuery(
    worldCatalogOptions({
      page,
      pageSize: DEFAULT_PAGE_SIZE,
      sort: null,
      dir: "asc",
    }),
  );

  const recovering = usePageRecovery(catalog, "page");

  const cards = useMemo(
    () => catalog.data?.items.map(catalogCard) ?? [],
    [catalog.data],
  );

  const onPage = useCallback(
    (next: number) => {
      setSearch((prev) =>
        withPage(
          prev,
          "page",
          next,
        ),
      );
    },
    [setSearch],
  );

  const { refetch } = catalog;

  const onRetry = useCallback(() => {
    void refetch();
  }, [refetch]);

  if (catalog.status === "pending" || recovering) {
    return { status: "pending" };
  }

  if (catalog.status === "error") {
    return { status: "error", error: catalog.error, onRetry };
  }

  return {
    status: "ready",
    body: {
      cards,
      empty: cards.length === 0 && catalog.data.total === 0,
      pager: {
        page: catalog.data.page,
        pageSize: catalog.data.pageSize,
        total: catalog.data.total,
        onPage,
      },
    },
  };
}
