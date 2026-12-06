import type { FileTableRow } from "@/api/files/types";
import type { Crumb } from "@/shared/components/crumbs";
import type {
  CanvasEdge,
  CanvasNode,
  HeatPoint,
} from "@/shared/components/graph-canvas";
import type { SymbolDrawerModel } from "@/shared/hooks/use-symbol-drawer";
import type { FileDrawerModel } from "@/shared/types/file-drawer";
import type { GraphTrace } from "@/shared/components/graph/types";
import type { DrawerFeedback } from "@/shared/types/drawer";
import type { PageModel } from "@/shared/types/page";
import type { RemoteTableModel } from "@/shared/types/table";
import type { RepoView } from "../utils/address";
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
  symbolDrawer: SymbolDrawerModel | null;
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
      trace?: GraphTrace;
      selected: string | null;
      onSelect: (id: string) => void;
    };
