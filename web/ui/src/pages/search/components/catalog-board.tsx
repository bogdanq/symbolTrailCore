import { Pager } from "@/shared/components/pager";
import { textOf } from "@/shared/components/query-error";
import {
  ScreenEmpty,
  ScreenError,
  ScreenSkeleton,
} from "@/shared/components/screen-state";
import { cn } from "@/shared/utils/cn";
import { useCatalogBoard } from "../hooks/use-catalog-board";
import { WorldSection } from "./catalog-world";

type CatalogBoardProps = { className?: string };

export function CatalogBoard({ className }: CatalogBoardProps) {
  const { catalog, repoResults, go, retry, recovering } = useCatalogBoard();

  if (catalog.status === "pending" || recovering) {
    return <ScreenSkeleton className={className} />;
  }

  if (catalog.status === "error") {
    return (
      <ScreenError
        className={className}
        message={textOf(catalog.error)}
        onRetry={retry}
      />
    );
  }

  if (catalog.data.total === 0) {
    return <ScreenEmpty className={className} text="пусто" />;
  }

  const showPager = catalog.data.total > catalog.data.pageSize;

  return (
    <div className={cn("flex flex-col", className)}>
      <div className="flex flex-col gap-6">
        {catalog.data.items.map((world, index) => (
          <WorldSection
            key={world.name}
            world={world}
            repos={repoResults[index]}
          />
        ))}
      </div>
      {showPager ? (
        <Pager
          className="border-t border-gray-200 px-3 py-2"
          page={catalog.data.page}
          pageSize={catalog.data.pageSize}
          total={catalog.data.total}
          onPage={go}
        />
      ) : null}
    </div>
  );
}
