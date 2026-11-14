import { memo } from "react";
import type { FileGroup } from "@/api/search/types";
import type { QueryToken } from "@/shared/types/search";
import { cn } from "@/shared/utils/cn";
import { CatalogBoard } from "./catalog-board";
import { SearchFile } from "./search-file";

type SearchResultsProps = {
  className?: string;
  groups: readonly FileGroup[];
  terms: readonly string[];
  tokens: readonly QueryToken[];
  openLine: number;
  active: boolean;
  unused: boolean;
  totalLabel: string;
};

export const SearchResults = memo(function SearchResults({
  className,
  groups,
  active,
  totalLabel,
  ...props
}: SearchResultsProps) {
  if (!active) {
    return (
      <div
        className={cn(
          "flex h-full min-h-0 flex-col gap-3 overflow-auto",
          className,
        )}
      >
        <p className="text-[13px] text-gray-500">
          Enter запускает поиск. Два пробела создают тег, один остаётся в
          тексте. индекс:, репо: и файл: — отдельные теги.
        </p>
        <CatalogBoard />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col gap-3 overflow-hidden",
        className,
      )}
    >
      {groups.length > 0 ? (
        <p className="shrink-0 text-[13px] text-gray-500" role="status">
          {totalLabel}
        </p>
      ) : null}

      {groups.length === 0 ? (
        <p className="text-[13px] text-gray-500">ничего не найдено</p>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
        {groups.map((group) => (
          <SearchFile
            key={`${group.world}:${group.repo}:${group.path}`}
            group={group}
            {...props}
          />
        ))}
      </div>
    </div>
  );
});
