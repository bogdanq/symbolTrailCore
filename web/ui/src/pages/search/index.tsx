import { Button } from "@base-ui/react/button";
import type { RefObject } from "react";
import { useSearchController } from "@/pages/search/hooks/use-search-controller";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { QueryField } from "./components/query-field";
import { SearchResults } from "./components/search-results";

type SearchPageProps = {
  className?: string;
  searchRef: RefObject<HTMLInputElement | null>;
};

export function SearchPage({ className, searchRef }: SearchPageProps) {
  const search = useSearchController();

  return (
    <div className={cn("flex h-full min-h-0 flex-col gap-3 p-3", className)}>
      <QueryField
        className="shrink-0"
        loading={search.fetching}
        editor={search.editor}
        suggestions={search.suggestions}
        inputRef={searchRef}
        onEdit={search.edit}
        onCommit={search.commit}
      />

      {search.suggestionsError ? (
        <Button
          className={cn(surface.control, "self-start px-2 py-1")}
          onClick={search.retrySuggestions}
        >
          повторить загрузку подсказок
        </Button>
      ) : null}

      <div
        className="min-h-0 flex-1 overflow-hidden"
        aria-busy={search.fetching}
      >
        {search.pending ? (
          <ScreenSkeleton />
        ) : search.error ? (
          <QueryError error={search.error} onRetry={search.retry} />
        ) : (
          <SearchResults
            groups={search.groups}
            terms={search.terms}
            tokens={search.tokens}
            openLine={search.openLine}
            active={search.active}
            unused={search.unused}
            totalLabel={search.totalLabel}
          />
        )}
      </div>

      {search.hasPages ? (
        <nav
          aria-label="Страницы поиска"
          className="flex shrink-0 items-center justify-end gap-2 border-t border-gray-200 pt-2"
        >
          <Button
            className={cn(surface.control, "px-2 py-1")}
            disabled={search.previousDisabled}
            onClick={search.previousPage}
          >
            назад
          </Button>
          <span className="text-[13px] text-gray-500" aria-live="polite">
            {search.pageLabel}
          </span>
          <Button
            className={cn(surface.control, "px-2 py-1")}
            disabled={search.nextDisabled}
            onClick={search.nextPage}
          >
            дальше
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
