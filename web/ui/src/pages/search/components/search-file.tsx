import { Link } from "react-router-dom";
import type { FileGroup } from "@/api/search/types";
import { useSearchFile } from "../hooks/use-search-file";
import { CodeBlock } from "@/shared/components/code-block";
import { Pager } from "@/shared/components/pager";
import { QueryError } from "@/shared/components/query-error";
import { surface } from "@/shared/constants/surface";
import type { QueryToken } from "@/shared/types/search";
import { cn } from "@/shared/utils/cn";
import { windowLines } from "@/shared/utils/window";
import { SearchFileExports } from "./search-file-exports";

export function SearchFile({
  group,
  tokens,
  terms,
  openLine,
  unused,
}: {
  group: FileGroup;
  tokens: readonly QueryToken[];
  terms: readonly string[];
  openLine: number;
  unused: boolean;
}) {
  const file = useSearchFile(
    group,
    tokens,
    unused,
    openLine,
  );

  return (
    <article
      className={cn(
        surface.panel,
        "flex shrink-0 flex-col overflow-hidden",
        file.opened && "h-full min-h-0",
      )}
      aria-busy={file.fetching}
    >
      <header className="shrink-0">
        <Link
          to={file.href}
          className={cn(
            "flex flex-wrap items-center gap-2 px-3 py-2 hover:bg-gray-50",
            file.opened && "bg-blue-50",
          )}
        >
          <span className={surface.badge}>{group.world}</span>
          <span className={surface.badge}>{group.repo}</span>
          <span className={cn(surface.badge, "font-mono")}>{group.path}</span>
        </Link>
      </header>

      <div
        aria-label="код файла"
        role={file.opened ? "region" : undefined}
        tabIndex={file.opened ? 0 : undefined}
        className={cn(
          file.opened ? "min-h-0 flex-1 overflow-auto" : "overflow-x-auto",
        )}
      >
        {file.error ? (
          <QueryError error={file.error} onRetry={file.retry} />
        ) : null}

        <CodeBlock
          lines={
            file.source === undefined ? file.lines : windowLines(file.source)
          }
          path={group.path}
          activeLine={file.opened ? openLine : 0}
          terms={terms}
          onLine={file.onLine}
        />
      </div>

      {file.opened ? (
        <footer className="max-h-[40%] shrink-0 overflow-y-auto">
          {file.totalLines > file.pageSize ? (
            <Pager
              className="border-t border-gray-200 p-2"
              page={file.page}
              pageSize={file.pageSize}
              total={file.totalLines}
              onPage={file.onPage}
            />
          ) : null}

          <SearchFileExports group={group} />
        </footer>
      ) : null}
    </article>
  );
}
