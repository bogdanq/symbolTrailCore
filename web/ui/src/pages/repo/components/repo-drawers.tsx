import { Drawer } from "@/shared/components/drawer";
import { FileDetails } from "@/shared/components/file-details-drawer";
import type { DrawerFeedback } from "@/shared/types/drawer";
import { SymbolBody } from "@/shared/components/symbol-body";
import type { FileDrawerModel } from "@/shared/types/file-drawer";

import type { RepoDirectoryDrawer as DirectoryDrawerModel } from "../types/directory";
import type { RepoSymbolDrawer } from "../types/page";
import { RepoDirectoryDetails } from "./repo-directory-drawer";

type RepoDrawersProps = {
  file: FileDrawerModel | null;
  symbol: RepoSymbolDrawer | null;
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
    <Drawer<FileDrawerModel | RepoSymbolDrawer | DirectoryDrawerModel>
      model={file ?? symbol ?? directory}
      feedback={feedback}
    >
      {(model) =>
        "file" in model ? (
          <FileDetails model={model} />
        ) : "table" in model ? (
          <RepoDirectoryDetails model={model} />
        ) : model.scan.decl ? (
          <SymbolBody
            world={model.world}
            decl={model.scan.decl}
            fanIn={model.scan.fanIn}
            fanOut={model.scan.fanOut}
            dead={model.scan.dead}
            source={model.source}
            sourcePending={model.sourcePending}
            sourceNote={model.sourceNote}
          />
        ) : null
      }
    </Drawer>
  );
}
