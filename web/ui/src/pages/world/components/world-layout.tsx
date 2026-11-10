import { Crumbs } from "@/shared/components/crumbs";
import { FileDetailsDrawer } from "@/shared/components/file-details-drawer";
import { cn } from "@/shared/utils/cn";

import type { WorldBody } from "../types/page";
import { DeclDrawerView } from "./decl-drawer";
import { DeclPageView } from "./decl-page";
import { FileTablePane } from "./file-table-pane";
import { LevelBar } from "./level-bar";
import { RepoTablePane } from "./repo-table-pane";
import { WorldCanvasView } from "./world-canvas";
import { WorldSummary } from "./world-summary";

export function WorldLayout({
  className,
  body,
}: {
  className?: string;
  body: WorldBody;
}) {
  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col gap-3 overflow-auto p-3",
        className,
      )}
    >
      <Crumbs
        items={[
          { label: body.name, to: `/w/${encodeURIComponent(body.name)}` },
        ]}
      />
      <LevelBar level={body.level} onLevel={body.onLevel} />
      <WorldSummary body={body} />

      {body.level === "links" ? (
        <DeclPageView model={body.declPage} />
      ) : (
        <WorldCanvasView canvas={body.canvas} />
      )}

      {body.fileTable && (
        <FileTablePane world={body.name} table={body.fileTable} />
      )}

      {body.repoTable && (
        <RepoTablePane
          className="max-h-72 shrink-0 overflow-auto rounded-lg border border-gray-200 bg-white"
          world={body.name}
          table={body.repoTable}
        />
      )}

      <FileDetailsDrawer
        model={body.fileDrawer}
        feedback={body.drawerFeedback}
      />
      <DeclDrawerView drawer={body.declPage.drawer} />
    </div>
  );
}
