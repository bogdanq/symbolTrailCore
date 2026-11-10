import { Pager } from "@/shared/components/pager";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { cn } from "@/shared/utils/cn";

import type { EdgePageModel } from "../types/edges";
import { EdgeCard } from "./edge-card";

type FileEdgesProps = {
  model: EdgePageModel;
  onLine?: (line: number) => void;
};

export function FileEdges({ model, onLine }: FileEdgesProps) {
  if (model.status === "pending") {
    return <ScreenSkeleton className="p-3" />;
  }

  if (model.status === "error") {
    return (
      <QueryError className="p-3" error={model.error} onRetry={model.onRetry} />
    );
  }

  if (model.status === "empty") {
    return <p className="px-3 py-2 text-[13px] text-gray-500">нет</p>;
  }

  return (
    <div>
      {model.list.local.length > 0 && (
        <ul>
          {model.list.local.map((edge) => (
            <EdgeCard {...edge} key={edge.key} onLine={onLine} />
          ))}
        </ul>
      )}

      {model.list.groups.map((group, index) => (
        <div key={group.repo}>
          <p
            className={cn(
              "bg-gray-50 px-3 py-2 text-[13px] font-medium text-gray-500",
              (model.list.local.length > 0 || index > 0) &&
                "border-t border-gray-200",
            )}
          >
            {group.repo}
          </p>
          <ul>
            {group.edges.map((edge) => (
              <EdgeCard {...edge} key={edge.key} onLine={onLine} />
            ))}
          </ul>
        </div>
      ))}

      {(model.total ?? 0) > model.pageSize ? (
        <Pager
          className="border-t border-gray-200 p-2"
          page={model.page}
          pageSize={model.pageSize}
          total={model.total ?? 0}
          onPage={model.onPage}
        />
      ) : null}
    </div>
  );
}
