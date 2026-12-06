import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { fetchDeclPage } from "@/api/chain/client";
import type { ChainRow, DeclPageQuery } from "@/api/chain/types";
import type { ApiError, Page } from "@/api/common/types";
import { usePageRecovery } from "@/shared/hooks/use-page-recovery";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import { useTableParams } from "@/shared/hooks/use-table-params";
import { withNode } from "@/shared/utils/address";
import { formatNumber } from "@/shared/utils/format";
import { DEFAULT_PAGE_SIZE } from "@/shared/utils/pagination";
import type { DeclPageModel } from "../types/decl";
import {
  DECL_NAME_PARAM,
  DECL_PAGE_PARAM,
  DECL_SORTS,
  DECL_TABLE_PREFIX,
  withDeclName,
} from "../utils/decl-query";
import { useDeclDrawer } from "./use-decl-drawer";

export function useDeclPage(world: string, enabled: boolean): DeclPageModel {
  const [search, setSearch] = useSearchParams();

  const { page, sort, dir, onPage, onSort } = useTableParams({
    prefix: DECL_TABLE_PREFIX,
    sorts: DECL_SORTS,
    defaultSort: "symbol",
  });

  const node = search.get("node");
  const nameFilter = search.get(DECL_NAME_PARAM) ?? "";

  const request: DeclPageQuery = {
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    sort,
    dir,
    hideTest: search.get("test") === "0",
    name: nameFilter.trim(),
  };

  const query = useQuery<Page<ChainRow>, ApiError | Error>({
    queryKey: ["slices", "decls", world, request],
    queryFn: ({ signal }) =>
      fetchDeclPage(
        world,
        request,
        signal,
      ),
    enabled: world !== "" && enabled,
  });

  const recovering = usePageRecovery(query, DECL_PAGE_PARAM);
  const onRetry = useQueryRetry(query);

  const onNameFilter = useCallback(
    (value: string) => {
      setSearch((prev) => withDeclName(prev, value), { replace: true });
    },
    [setSearch],
  );

  const onSelect = useCallback(
    (id: string) => {
      setSearch((prev) => withNode(prev, id));
    },
    [setSearch],
  );

  const onClose = useCallback(() => {
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("node");

      return next;
    });
  }, [setSearch]);

  const drawer = useDeclDrawer(
    world,
    node,
    enabled,
    onClose,
  );

  const base: DeclPageModel = {
    status: "idle",
    error: null,
    onRetry,
    rows: [],
    total: 0,
    page,
    pagerPage: 0,
    pageSize: DEFAULT_PAGE_SIZE,
    sort: { id: sort, dir },
    selected: node,
    nameFilter,
    onNameFilter,
    onPage,
    onSort,
    onSelect,
    label: null,
    drawer,
  };

  if (!enabled) {
    return base;
  }

  if (query.status === "pending" || recovering) {
    return { ...base, status: "pending" };
  }

  if (query.status === "error") {
    return { ...base, status: "error", error: query.error };
  }

  const data = query.data;

  if (data.total === 0) {
    return { ...base, status: "empty" };
  }

  return {
    ...base,
    status: "ready",
    rows: data.items,
    total: data.total,
    page: data.page,
    pagerPage: data.page,
    pageSize: data.pageSize,
    label: `Вершин: ${formatNumber(data.total)}`,
  };
}
