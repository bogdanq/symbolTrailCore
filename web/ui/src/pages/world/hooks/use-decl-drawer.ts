import { useQuery } from "@tanstack/react-query";
import type { UseQueryResult } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { ChainRow } from "@/api/chain/types";
import type { ApiError } from "@/api/common/types";
import type { NodeDetail } from "@/api/graph/types";
import type { SourceSlice } from "@/api/source/types";
import { textOf } from "@/shared/components/query-error";
import { declHeadOptions } from "@/shared/queries/chain";
import { sourceSliceOptions } from "@/shared/queries/source";
import { useNodeDetail } from "@/shared/hooks/use-graph-slice";
import type { DeclDrawer } from "../types/decl";
import { splitDeclNode } from "../utils/decls";

export function useDeclDrawer(
  world: string,
  node: string | null,
  enabled: boolean,
  onClose: () => void,
): DeclDrawer | null {
  const declRef = useMemo(() => splitDeclNode(node ?? ""), [node]);

  const opened = enabled && declRef !== null;

  const declRow = useQuery(
    declHeadOptions(
      world,
      declRef?.repo ?? "",
      declRef?.file ?? "",
      declRef?.symbol ?? "",
      opened,
    ),
  );

  const detail = useNodeDetail(
    world,
    declRef?.repo ?? "",
    declRef?.symbol ?? "",
    opened,
  );

  const decl = declRow.status === "success" ? declRow.data : undefined;

  const source = useQuery(
    sourceSliceOptions(
      world,
      decl?.repo ?? declRef?.repo ?? "",
      decl?.file ?? declRef?.file ?? "",
      { line: decl !== undefined && decl.line > 0 ? decl.line : 1 },
      opened && decl !== undefined,
    ),
  );

  const { refetch } = declRow;

  const onRetry = useCallback(() => {
    void refetch();
    void detail.refetch();
  }, [refetch, detail]);

  return useMemo(
    () =>
      drawerOf(
        world,
        opened ? declRef : null,
        declRow,
        detail,
        source,
        onClose,
        onRetry,
      ),
    [world, opened, declRef, declRow, detail, source, onClose, onRetry],
  );
}

function drawerOf(
  world: string,
  declRef: { repo: string; file: string; symbol: string } | null,
  declRow: UseQueryResult<ChainRow, ApiError | Error>,
  detail: UseQueryResult<NodeDetail, Error>,
  source: UseQueryResult<SourceSlice, ApiError | Error>,
  onClose: () => void,
  onRetry: () => void,
): DeclDrawer | null {
  if (declRef === null) {
    return null;
  }

  const title =
    declRow.status === "success" ? declRow.data.name : declRef.symbol;

  if (declRow.status === "pending") {
    return { status: "pending", title, onClose };
  }

  if (declRow.status === "error") {
    return {
      status: "error",
      title,
      error: declRow.error,
      onRetry,
      onClose,
    };
  }

  if (detail.status === "pending") return { status: "pending", title, onClose };

  if (detail.status === "error")
    return { status: "error", title, error: detail.error, onClose, onRetry };

  const decl = declRow.data;

  return {
    status: "ready",
    title: decl.name,
    world,
    onClose,
    decl,
    fanIn: detail.data.fanIn,
    fanOut: detail.data.fanOut,
    dead: detail.data.dead,
    source: source.data,
    sourcePending: source.isFetching,
    sourceNote: source.isError ? textOf(source.error) : "",
  };
}
