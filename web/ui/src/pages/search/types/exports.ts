import type { ExportRef } from "@/api/exports/types";
import type { NodeDetail } from "@/api/graph/types";
import type { SourceSlice } from "@/api/source/types";

export type SearchUsageDrawer = {
  title: string;
  world: string;
  reference: ExportRef;
  exportName: string;
  detail: NodeDetail;
  source: SourceSlice | undefined;
  sourcePending: boolean;
  sourceNote: string;
  onClose: () => void;
};
