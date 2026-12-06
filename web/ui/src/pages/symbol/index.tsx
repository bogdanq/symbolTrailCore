import { GraphCanvasLoading } from "@/shared/components/graph-canvas";
import { PageState } from "@/shared/components/page-state";
import { cn } from "@/shared/utils/cn";

import { SymbolLayout } from "./components/symbol-layout";
import { useSymbolPage } from "./hooks/use-symbol-page";

type SymbolPageProps = { className?: string };

export function SymbolPage({ className }: SymbolPageProps) {
  const page = useSymbolPage();

  if (page.status === "pending") {
    return (
      <div className={cn("grid grid-cols-2 gap-3 p-3", className)}>
        <GraphCanvasLoading />
      </div>
    );
  }

  if (page.status !== "ready") {
    return <PageState className={className} issue={page} />;
  }

  return <SymbolLayout className={className} body={page.body} />;
}
