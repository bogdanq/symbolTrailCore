import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import type { Page } from "@/api/common/types";
import { DEFAULT_PAGE_SIZE, pageCountOf } from "@/shared/utils/pagination";
import { useQueryRetry } from "./use-query-retry";

export function useSlicePage<Row, Result extends Page<Row> = Page<Row>>(
  key: readonly string[],
  read: (page: number, pageSize: number) => Promise<Result>,
  enabled = true,
) {
  const scope = JSON.stringify(key);
  const [position, setPosition] = useState({ scope, page: 0 });
  const page = position.scope === scope ? position.page : 0;
  const client = useQueryClient();

  const query = useQuery({
    queryKey: [...key, page, DEFAULT_PAGE_SIZE],
    queryFn: () => read(page, DEFAULT_PAGE_SIZE),
    enabled,
  });

  const lastPage = pageCountOf(query.data?.total ?? 0, DEFAULT_PAGE_SIZE) - 1;
  const recovering = query.status === "success" && page > lastPage;

  useEffect(() => {
    if (!recovering) return;

    void client.invalidateQueries({
      queryKey: [...key, lastPage, DEFAULT_PAGE_SIZE],
      exact: true,
      refetchType: "none",
    });

    setPosition({ scope, page: lastPage });
  }, [recovering, lastPage, scope, client, key]);

  const onPage = useCallback(
    (next: number) => setPosition({ scope, page: next }),
    [scope],
  );

  const onRetry = useQueryRetry(query);

  return {
    data: query.data,
    status: recovering ? ("pending" as const) : query.status,
    items: query.data?.items ?? [],
    total: query.data?.total,
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    error: query.error,
    onPage,
    onRetry,
  };
}
