import { GraphCanvasLoading } from "@/shared/components/graph-canvas";
import { PageState } from "@/shared/components/page-state";
import { cn } from "@/shared/utils/cn";

import { FileLayout } from "./components/file-layout";
import { useFilePage } from "./hooks/use-file-page";

type FilePageProps = { className?: string };

export function FilePage({ className }: FilePageProps) {
  const page = useFilePage();

  if (page.status === "pending") {
    return (
      <div className={cn("p-3", className)}>
        <GraphCanvasLoading />
      </div>
    );
  }

  if (page.status !== "ready") {
    return <PageState className={className} issue={page} />;
  }

  return <FileLayout className={className} body={page.body} />;
}
