import type { FileDrawerModel } from "@/shared/types/file-drawer";
import type { DrawerFeedback } from "@/shared/types/drawer";

import { Drawer } from "./drawer";
import { ExportRefs } from "./export-refs";
import { FileBody } from "./file-body";

type FileDetailsDrawerProps = {
  className?: string;
  model: FileDrawerModel | null;
  feedback?: DrawerFeedback | null;
};

export function FileDetailsDrawer({
  className,
  model,
  feedback,
}: FileDetailsDrawerProps) {
  return (
    <Drawer model={model} feedback={feedback}>
      {(file) => <FileDetails className={className} model={file} />}
    </Drawer>
  );
}

export function FileDetails({
  className,
  model: file,
}: {
  className?: string;
  model: FileDrawerModel;
}) {
  return (
    <FileBody
      className={className}
      world={file.world}
      file={file.file}
      openHref={file.openHref}
      heat={file.heat}
      heatPending={file.heatPending}
      heatNote={file.heatNote}
      fanIn={file.fanIn}
      fanInPending={file.fanInPending}
      fanInNote={file.fanInNote}
      source={file.source}
      sourcePending={file.sourcePending}
      sourceNote={file.sourceNote}
      onOpen={file.onOpen}
    >
      <ExportRefs model={file.exports} world={file.world} />
    </FileBody>
  );
}
