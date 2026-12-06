import { Button } from "@base-ui/react/button";
import { useFileNames } from "@/shared/hooks/use-file-names";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import { specifierText } from "@/shared/utils/metrics";
import { nodeId } from "@/shared/utils/node-id";
import { DEFAULT_PAGE_SIZE } from "@/shared/utils/pagination";
import { Pager } from "./pager";
import { QueryError } from "./query-error";
import { ScreenSkeleton } from "./screen-state";

type FileNamesProps = {
  world: string;
  repo: string;
  file: string;
  onOpen: (node: string) => void;
};

export function FileNames({ world, repo, file, onOpen }: FileNamesProps) {
  const { query, page, onPage, onRetry, recovering } = useFileNames(
    world,
    repo,
    file,
  );

  return (
    <section
      aria-label="импортируемые имена"
      className="flex flex-col gap-2 border-t border-gray-200 pt-3"
    >
      <p className="text-[13px] text-gray-500">
        то, что импортирует этот файл ({formatNumber(query.data?.total)})
      </p>

      {query.status === "pending" || recovering ? (
        <ScreenSkeleton />
      ) : query.status === "error" ? (
        <QueryError error={query.error} onRetry={onRetry} />
      ) : (
        <>
          {query.data.total === 0 ? (
            <p className="text-[13px] text-gray-500">нет</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {query.data.items.map((item) => (
                <Button
                  key={`${item.edgeId}:${item.ord}`}
                  type="button"
                  className={cn(
                    "rounded-md text-[13px] text-blue-600",
                    "focus:outline-none focus:ring-2 focus:ring-blue-500/20",
                  )}
                  onClick={() =>
                    onOpen(nodeId(item.targetRepo, item.targetFile))
                  }
                >
                  {specifierText(
                    item.kind,
                    item.name,
                    item.targetFile,
                  )}
                </Button>
              ))}
            </div>
          )}

          {query.data.total > DEFAULT_PAGE_SIZE ? (
            <Pager
              page={page}
              pageSize={DEFAULT_PAGE_SIZE}
              total={query.data.total}
              onPage={onPage}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
