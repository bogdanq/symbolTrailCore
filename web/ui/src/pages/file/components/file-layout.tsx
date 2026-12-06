import { Pager } from "@/shared/components/pager";
import { useMemo } from "react";
import { windowLines } from "@/shared/utils/window";
import { CodeBlock } from "@/shared/components/code-block";
import { Crumbs } from "@/shared/components/crumbs";
import { FileDetailsDrawer } from "@/shared/components/file-details-drawer";
import { GraphCanvas } from "@/shared/components/graph-canvas";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";

import type { FilePageBody } from "../types/page";
import { FileEdges } from "./file-edges";

type FileLayoutProps = { className?: string; body: FilePageBody };

export function FileLayout({ className, body }: FileLayoutProps) {
  const lines = useMemo(() => windowLines(body.source), [body.source]);

  return (
    <div
      className={cn(
        "flex h-screen flex-col gap-3 overflow-hidden p-3",
        className,
      )}
    >
      <Crumbs items={body.crumbs} />
      <GraphCanvas
        layout="graph"
        nodes={body.graph.nodes}
        edges={body.graph.edges}
        home={{ kind: "node", id: body.home }}
        selected={body.selected}
        onSelect={body.onSelect}
      />
      <div className="grid min-h-0 w-full flex-1 shrink-0 grid-cols-3 gap-3">
        <section className="min-w-0 overflow-auto rounded-lg border border-gray-200 bg-white">
          <h2 className="border-b border-gray-200 px-3 py-2 text-[13px] font-medium text-gray-900">
            Кто импортирует ({formatNumber(body.importers.total)})
          </h2>
          <FileEdges model={body.importers} />
        </section>
        <section className="max-h-[36rem] min-w-0 overflow-auto rounded-lg border border-gray-200 bg-white">
          <CodeBlock
            lines={lines}
            path={body.file.id}
            activeLine={body.line}
            marks={body.marks}
            onLine={body.onLine}
          />
          <Pager
            className="border-t border-gray-200 p-2"
            page={body.sourcePage}
            pageSize={body.sourcePageSize}
            total={body.source.totalLines ?? 1}
            onPage={body.onSourcePage}
          />
        </section>
        <section className="min-w-0 overflow-auto rounded-lg border border-gray-200 bg-white">
          <h2 className="border-b border-gray-200 px-3 py-2 text-[13px] font-medium text-gray-900">
            Кого импортирует ({formatNumber(body.targets.total)})
          </h2>
          <FileEdges model={body.targets} onLine={body.onLine} />
        </section>
      </div>

      <FileDetailsDrawer model={body.drawer} feedback={body.drawerFeedback} />
    </div>
  );
}
