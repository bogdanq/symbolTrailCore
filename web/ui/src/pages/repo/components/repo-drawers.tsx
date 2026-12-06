import { Drawer } from "@/shared/components/drawer";
import { FileDetails } from "@/shared/components/file-details-drawer";
import type { DrawerFeedback } from "@/shared/types/drawer";
import { SymbolBody } from "@/shared/components/symbol-body";
import type { SymbolDrawerModel } from "@/shared/hooks/use-symbol-drawer";
import type { FileDrawerModel } from "@/shared/types/file-drawer";

import type { RepoDirectoryDrawer as DirectoryDrawerModel } from "../types/directory";
import { RepoDirectoryDetails } from "./repo-directory-drawer";

type RepoDrawersProps = {
  file: FileDrawerModel | null;
  symbol: SymbolDrawerModel | null;
  directory: DirectoryDrawerModel | null;
  feedback?: DrawerFeedback | null;
};

export function RepoDrawers({
  file,
  symbol,
  directory,
  feedback,
}: RepoDrawersProps) {
  return (
    <Drawer<FileDrawerModel | SymbolDrawerModel | DirectoryDrawerModel>
      model={file ?? symbol ?? directory}
      feedback={feedback}
    >
      {(model) =>
        "file" in model ? (
          <FileDetails model={model} />
        ) : "table" in model ? (
          <RepoDirectoryDetails model={model} />
        ) : (
          <SymbolBody {...model} />
        )
      }
    </Drawer>
  );
}
