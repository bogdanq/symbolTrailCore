import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import type { Page } from "@/api/common/types";
import { pageCountOf, pageNumberOf } from "@/shared/utils/pagination";
import { withPage } from "@/shared/utils/table-query";

type PageQueryState = {
  data: Pick<Page<unknown>, "page" | "pageSize" | "total"> | undefined;
  status: "pending" | "error" | "success";
  isEnabled: boolean;
  isPlaceholderData: boolean;
};

const NO_RESET_KEYS: readonly string[] = [];

export function usePageRecovery(
  query: PageQueryState,
  pageKey: string,
  resetKeys: readonly string[] = NO_RESET_KEYS,
): boolean {
  const [search, setSearch] = useSearchParams();
  const requestedPage = pageNumberOf(search.get(pageKey));

  const data =
    query.isEnabled && query.status === "success" && !query.isPlaceholderData
      ? query.data
      : undefined;

  const lastPage =
    data === undefined
      ? requestedPage
      : pageCountOf(data.total, data.pageSize) - 1;

  const targetPage = Math.min(requestedPage, lastPage);

  const recovering =
    data?.page === requestedPage && targetPage !== requestedPage;

  useEffect(() => {
    if (!recovering) {
      return;
    }

    setSearch(
      (previous) => {
        if (pageNumberOf(previous.get(pageKey)) !== requestedPage) {
          return previous;
        }

        const next = withPage(
          previous,
          pageKey,
          targetPage,
        );

        for (const key of resetKeys) {
          next.delete(key);
        }

        return next;
      },
      { replace: true },
    );
  }, [recovering, pageKey, requestedPage, targetPage, resetKeys, setSearch]);

  return recovering;
}
