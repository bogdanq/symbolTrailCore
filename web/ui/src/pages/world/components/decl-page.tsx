import { Pager } from "@/shared/components/pager";
import { QueryError } from "@/shared/components/query-error";
import { ScreenEmpty, ScreenSkeleton } from "@/shared/components/screen-state";

import type { DeclPageModel } from "../types/decl";
import { DeclTable } from "./decl-table";

export function DeclPageView({ model }: { model: DeclPageModel }) {
  if (model.status === "idle") {
    return null;
  }

  if (model.status === "pending") {
    return <ScreenSkeleton className="min-h-0 flex-1" />;
  }

  if (model.status === "error") {
    return (
      <QueryError
        className="min-h-0 flex-1"
        error={model.error}
        onRetry={model.onRetry}
      />
    );
  }

  if (model.status === "empty") {
    return <ScreenEmpty className="min-h-0 flex-1" text="вершины не найдены" />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DeclTable
        className="min-h-0 flex-1"
        rows={model.rows}
        total={model.total}
        page={model.page}
        sort={model.sort}
        selected={model.selected}
        onSelect={model.onSelect}
        onSort={model.onSort}
      />
      <Pager
        className="shrink-0 px-1 py-2"
        page={model.pagerPage}
        pageSize={model.pageSize}
        total={model.total}
        onPage={model.onPage}
      />
    </div>
  );
}
