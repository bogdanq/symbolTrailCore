import { Toggle } from "@base-ui/react/toggle";
import { Toolbar } from "@base-ui/react/toolbar";
import { useId } from "react";

import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";

import { useSymbolTabs } from "../hooks/use-symbol-tabs";
import type { SymbolListBody } from "../types/page";
import { SimilarList } from "./similar";
import { CommitPage } from "./commits";
import { Places, PlacesSummary, usePlaces } from "./places";

const TAB_CLASS = cn(
  surface.control,
  "data-[pressed]:border-blue-200 data-[pressed]:bg-blue-50",
  "data-[pressed]:text-blue-700",
  "aria-pressed:border-blue-200 aria-pressed:bg-blue-50",
  "aria-pressed:text-blue-700",
);

export function SymbolTabs({ body }: { body: SymbolListBody }) {
  const tabs = useSymbolTabs();
  const placesActive = tabs.tab === "places";
  const places = usePlaces(body, placesActive);
  const placesSummaryId = useId();

  const selectPlaces = (pressed: boolean) => {
    if (pressed && !placesActive) places.onPage(0);

    tabs.onPlaces(pressed);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white">
      <Toolbar.Root className="flex shrink-0 flex-wrap gap-2 border-b border-gray-200 px-3 py-2">
        <Toggle
          className={cn(
            TAB_CLASS,
            "flex max-w-full flex-wrap items-center gap-x-3 gap-y-1.5 text-left",
          )}
          pressed={placesActive}
          onPressedChange={selectPlaces}
          aria-label="Места использования"
          aria-describedby={places.data ? placesSummaryId : undefined}
        >
          <span>Места использования</span>
          {places.data && (
            <PlacesSummary
              id={placesSummaryId}
              counts={places.data.roleCounts}
            />
          )}
        </Toggle>
        <Toggle
          className={TAB_CLASS}
          pressed={tabs.tab === "commits"}
          onPressedChange={tabs.onCommits}
        >
          Коммиты
        </Toggle>
        <Toggle
          className={TAB_CLASS}
          pressed={tabs.tab === "similar"}
          onPressedChange={tabs.onSimilar}
        >
          Похожие по смыслу
        </Toggle>
      </Toolbar.Root>
      <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
        {placesActive && <Places model={places} />}

        {tabs.tab === "commits" && <CommitPage body={body} />}

        {tabs.tab === "similar" && <SimilarList body={body} />}
      </div>
    </div>
  );
}
