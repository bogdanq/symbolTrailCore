import type { UseQueryResult } from "@tanstack/react-query";
import { useCallback } from "react";
import type { ApiError, Page } from "@/api/common/types";
import type { RemoteTableModel, TableControls } from "@/shared/types/table";
import { usePageRecovery } from "./use-page-recovery";

export function useRemoteTable<Row>(
  query: UseQueryResult<Page<Row>, ApiError | Error>,
  controls: TableControls,
  pageKey: string,
): RemoteTableModel<Row> {
  const recovering = usePageRecovery(query, pageKey);

  const { refetch } = query;

  const onRetry = useCallback(() => {
    void refetch();
  }, [refetch]);

  const base = { ...controls, onRetry };

  if (query.status === "pending" || recovering) {
    return { ...base, status: "pending" };
  }

  if (query.status === "error") {
    return { ...base, status: "error", error: query.error };
  }

  return {
    ...base,
    status: "ready",
    rows: query.data.items,
    total: query.data.total,
    page: query.data.page,
    pageSize: query.data.pageSize,
  };
}
