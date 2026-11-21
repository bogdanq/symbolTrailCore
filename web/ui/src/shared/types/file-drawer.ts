import type { FileSlice } from "@/api/files/types";
import type { HeatRow } from "@/api/heat/types";
import type { SourceSlice } from "@/api/source/types";
import type { ExportRefsState } from "@/shared/hooks/export-refs";

export type FileDrawerModel = {
  title: string;
  file: FileSlice;
  openHref: string;
  heat: HeatRow | undefined;
  heatPending: boolean;
  heatNote: string;
  fanIn: number | null;
  fanInPending: boolean;
  fanInNote: string;
  source: SourceSlice | undefined;
  sourcePending: boolean;
  sourceNote: string;
  exports: ExportRefsState;
  world: string;
  onOpen: (id: string) => void;
  onClose: () => void;
};
