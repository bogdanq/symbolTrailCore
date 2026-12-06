import { useQuery } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { ExportRef } from "@/api/exports/types";
import { fetchNodeAt } from "@/api/graph/client";
import type { FileGroup } from "@/api/search/types";
import { textOf } from "@/shared/components/query-error";
import { useExportRefs } from "@/shared/hooks/export-refs";
import { useQueryRetry } from "@/shared/hooks/use-query-retry";
import { sourceSliceOptions } from "@/shared/queries/source";
import { drawerFeedback } from "@/shared/utils/drawer-feedback";
import type { SearchUsageDrawer } from "../types/exports";

export function useSearchFileExports(group: FileGroup) {
  const { world, repo, path } = group;
  const exports = useExportRefs(world, { repo, id: path });
  const [picked, setPicked] = useState<ExportRef | null>(null);

  const onClose = useCallback(() => setPicked(null), []);

  const detail = useQuery({
    queryKey: [
      "slices",
      "node-at",
      world,
      picked?.repo,
      picked?.file,
      picked?.line,
    ],
    queryFn: () =>
      fetchNodeAt(
        world,
        picked?.repo ?? "",
        picked?.file ?? "",
        picked?.line ?? 0,
      ),
    enabled: picked !== null,
  });

  const referenceLabel = picked ? `${picked.file}:${picked.line}` : "";

  const source = useQuery(
    sourceSliceOptions(
      world,
      picked?.repo ?? "",
      picked?.file ?? "",
      { line: picked?.line ?? 1 },
      picked !== null && detail.isSuccess,
    ),
  );

  const onRetry = useQueryRetry(detail);

  const drawer: SearchUsageDrawer | null =
    picked !== null && detail.data !== undefined
      ? {
          title: detail.data.decl?.name ?? referenceLabel,
          world,
          reference: picked,
          exportName: exports.selected ?? "",
          detail: detail.data,
          source: source.data,
          sourcePending: source.isPending,
          sourceNote: source.isError ? textOf(source.error) : "",
          onClose,
        }
      : null;

  return {
    exports,
    onOpenRef: setPicked,
    drawer,
    feedback: drawerFeedback(
      picked === null ? null : referenceLabel,
      detail,
      onClose,
      onRetry,
    ),
  };
}
