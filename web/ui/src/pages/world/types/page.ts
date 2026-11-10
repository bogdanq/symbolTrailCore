import type { FileTableRow } from "@/api/files/types";
import type { RepoTableRow } from "@/api/repos/types";
import type { CanvasEdge, CanvasNode } from "@/shared/components/graph-canvas";
import type { FileDrawerModel } from "@/shared/types/file-drawer";
import type { DrawerFeedback } from "@/shared/types/drawer";
import type { RemoteTableModel } from "@/shared/types/table";
import type { WorldLevel } from "../utils/level";
import type { DeclPageModel } from "./decl";

export type WorldCanvas =
  | { status: "pending" }
  | { status: "error"; error: unknown; onRetry: () => void }
  | { status: "empty"; text: string }
  | {
      status: "graph";
      layout: "graph" | "folders" | "heat";
      nodes: CanvasNode[];
      edges: CanvasEdge[];
      selected: string | null;
      onSelect: (id: string) => void;
    };

export type WorldBody = {
  name: string;
  level: WorldLevel;
  hideTest: boolean;
  onLevel: (level: WorldLevel) => void;
  onHideTest: (hidden: boolean) => void;
  repoCount: number;
  cycles: number;
  declPage: DeclPageModel;
  canvas: WorldCanvas;
  repoTable: RemoteTableModel<RepoTableRow> | null;
  fileTable: RemoteTableModel<FileTableRow> | null;
  drawerFeedback: DrawerFeedback | null;
  fileDrawer: FileDrawerModel | null;
};
