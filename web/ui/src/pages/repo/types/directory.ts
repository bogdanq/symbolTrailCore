import type { FileTableRow } from "@/api/files/types";
import type { RemoteTableModel } from "@/shared/types/table";

export type DirectoryTarget = {
  repo: string;
  path: string;
};

export type RepoDirectoryDrawer = DirectoryTarget & {
  title: string;
  world: string;
  href: string;
  deadHref: string;
  table: RemoteTableModel<FileTableRow>;
  onClose: () => void;
};
