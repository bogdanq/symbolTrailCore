import { PageState } from "@/shared/components/page-state";
import { Pager } from "@/shared/components/pager";
import { ScreenEmpty } from "@/shared/components/screen-state";
import { cn } from "@/shared/utils/cn";

import { WorldCard } from "./components/world-card";
import { useWorldsPage } from "./hooks/use-worlds-page";

type WorldsPageProps = { className?: string };

export function WorldsPage({ className }: WorldsPageProps) {
  const page = useWorldsPage();

  if (page.status !== "ready") {
    return <PageState className={className} issue={page} />;
  }

  return (
    <div className={cn("flex flex-col", className)}>
      {page.body.empty ? (
        <ScreenEmpty className="p-3" text="пусто" />
      ) : (
        <>
          {page.body.cards.length > 0 && (
            <ul className="grid grid-cols-1 gap-3 p-3 md:grid-cols-2 xl:grid-cols-3">
              {page.body.cards.map((world) => (
                <WorldCard key={world.name} world={world} />
              ))}
            </ul>
          )}

          <Pager
            className="border-t border-gray-200 px-3 py-2"
            {...page.body.pager}
          />
        </>
      )}
    </div>
  );
}
