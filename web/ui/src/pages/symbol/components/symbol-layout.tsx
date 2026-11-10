import { Crumbs } from "@/shared/components/crumbs";
import { GraphCanvas } from "@/shared/components/graph-canvas";
import { cn } from "@/shared/utils/cn";

import type { SymbolPageBody } from "../types/page";
import { SymbolDrawer } from "./symbol-drawer";
import { SymbolSource } from "./symbol-source";
import { SymbolSummary } from "./symbol-summary";
import { SymbolTabs } from "./symbol-tabs";

export function SymbolLayout({
  className,
  body,
}: {
  className?: string;
  body: SymbolPageBody;
}) {
  return (
    <div
      className={cn(
        "flex h-screen flex-col gap-3 overflow-hidden p-3",
        className,
      )}
    >
      <Crumbs items={body.crumbs} />
      <div className="grid h-[50dvh] min-h-0 shrink-0 grid-cols-2 gap-3">
        <GraphCanvas
          className="h-full min-h-0"
          layout="graph"
          nodes={body.graph.nodes}
          edges={body.graph.edges}
          home={{ kind: "node", id: body.home }}
          selected={body.selected}
          onSelect={body.onSelect}
        />
        <div className="flex min-h-0 min-w-0 flex-col gap-3 overflow-hidden">
          <SymbolSummary body={body} />
          <SymbolSource body={body} />
        </div>
      </div>
      <SymbolTabs body={body} />
      <SymbolDrawer drawer={body.drawer} feedback={body.drawerFeedback} />
    </div>
  );
}
