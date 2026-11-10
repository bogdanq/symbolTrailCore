import type { FileTableRow } from "@/api/files/types";
import type { SourceSlice } from "@/api/source/types";
import type { Crumb } from "@/shared/components/crumbs";
import type {
  CanvasEdge,
  CanvasNode,
  HeatPoint,
} from "@/shared/components/graph-canvas";
import type { FileDrawerModel } from "@/shared/types/file-drawer";
import type { DrawerFeedback } from "@/shared/types/drawer";
import type { PageModel } from "@/shared/types/page";
import type { RemoteTableModel } from "@/shared/types/table";
import type { RepoView } from "../utils/address";
import type { SymbolScan } from "../utils/repo-view";
import type { RepoDirectoryDrawer } from "./directory";

export type RepoPageModel = PageModel<RepoBody>;

export type RepoBody = {
  crumbs: readonly Crumb[];
  view: RepoView;
  prefix: string;
  hideTest: boolean;
  world: string;
  repo: string;
  deadHref: string;
  onView: (view: RepoView) => void;
  onPrefix: (value: string) => void;
  onHideTest: (hidden: boolean) => void;
  label: string | null;
  canvas: RepoCanvas;
  table: RemoteTableModel<FileTableRow>;
  drawerFeedback: DrawerFeedback | null;
  fileDrawer: FileDrawerModel | null;
  symbolDrawer: RepoSymbolDrawer | null;
  directoryDrawer: RepoDirectoryDrawer | null;
};

export type RepoCanvas =
  | { status: "error"; error: unknown; onRetry: () => void }
  | { status: "pending" }
  | { status: "empty" }
  | {
      status: "graph";
      layout: "heat" | "graph";
      nodes: CanvasNode[];
      edges: CanvasEdge[];
      heat: HeatPoint[];
      selected: string | null;
      onSelect: (id: string) => void;
    };

export type RepoSymbolDrawer = {
  title: string;
  world: string;
  scan: SymbolScan;
  source: SourceSlice | undefined;
  sourcePending: boolean;
  sourceNote: string;
  onClose: () => void;
};
