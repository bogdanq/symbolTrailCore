import { useMemo } from "react";
import { fetchPlaces } from "@/api/symbols/client";
import type { SymbolPlace, SymbolPlacesPage } from "@/api/symbols/types";
import { CodeBlock } from "@/shared/components/code-block";
import { Pager } from "@/shared/components/pager";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { surface } from "@/shared/constants/surface";
import { useSlicePage } from "@/shared/hooks/use-slice-page";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import { openedOnLine } from "@/shared/utils/opened";
import { windowLines } from "@/shared/utils/window";
import type { SymbolListBody } from "../types/page";
import {
  groupPlaces,
  placeCounts,
  placeGroupLabel,
  placeDetails,
} from "../utils/places";

export function usePlaces(
  body: SymbolListBody,
  enabled: boolean,
  kind: "exact" | "possible" = "exact",
) {
  const { world, repo, decl } = body;

  return useSlicePage<SymbolPlace, SymbolPlacesPage>(
    ["slices", "symbol-places", world, repo, decl.file, decl.symbol, kind],
    (page, size) =>
      fetchPlaces(
        world,
        repo,
        decl.file,
        decl.symbol,
        page,
        size,
        kind === "possible",
      ),
    enabled,
  );
}

export function PlacesSummary({
  data,
  id,
}: {
  data: SymbolPlacesPage;
  id: string;
}) {
  const counts = placeCounts(data);
  const { possibleTotal } = data;

  return (
    <span id={id} className="flex flex-wrap gap-1">
      {counts.length === 0 && possibleTotal === 0 && (
        <span className={surface.badge}>мест нет</span>
      )}

      {counts.map(({ key, label, count }) => (
        <span key={key} className={surface.badge}>
          {label}{" "}
          <span className="font-semibold tabular-nums text-gray-900">
            {formatNumber(count)}
          </span>
        </span>
      ))}

      {possibleTotal > 0 && (
        <span
          className={cn(
            surface.badge,
            "border-amber-200 bg-amber-50 text-amber-900",
          )}
        >
          возможных{" "}
          <span className="font-semibold tabular-nums">
            {formatNumber(possibleTotal)}
          </span>
        </span>
      )}
    </span>
  );
}

export function Places({ model }: { model: ReturnType<typeof usePlaces> }) {
  const groups = useMemo(() => groupPlaces(model.items), [model.items]);

  if (model.status === "pending") return <ScreenSkeleton />;

  if (model.status === "error")
    return <QueryError error={model.error} onRetry={model.onRetry} />;

  if (groups.length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-2">
          <h3 className="text-[13px] font-medium text-gray-900">
            {group.form}
            <span className="font-normal text-gray-500">
              {" · "}
              {placeGroupLabel(group)}
            </span>
          </h3>
          {group.places.map((place) => (
            <PlaceWindow key={place.id} place={place} />
          ))}
        </section>
      ))}

      {model.total !== undefined && model.total > model.pageSize && (
        <Pager {...model} total={model.total} />
      )}
    </div>
  );
}

function PlaceWindow({ place }: { place: SymbolPlace }) {
  const details = placeDetails(place);

  return (
    <div className="overflow-auto rounded-md border border-gray-200">
      {place.viaType && (
        <p className="px-2 pt-1 text-[13px] text-gray-500">Через поле типа</p>
      )}

      {details && (
        <p className="px-2 pt-1 text-[13px] text-gray-500">{details}</p>
      )}

      {place.candidates && (
        <p className="break-words bg-amber-50 px-2 py-1 text-[13px] text-amber-900">
          Возможные цели ·{" "}
          <span className="font-mono">{place.candidates.names.join(", ")}</span>
          {!place.candidates.complete && " · список неполный"}
        </p>
      )}

      <PlaceSource place={place} />
    </div>
  );
}

function PlaceSource({ place }: { place: SymbolPlace }) {
  if (!place.source)
    return <p className="text-[13px] text-gray-900">{place.sourceError}</p>;

  const lines = windowLines(place.source);
  const text = lines.find((row) => row.line === place.line)?.text ?? "";

  const opened = openedOnLine(
    text,
    place.name,
    place.nth,
    place.column,
  );

  return (
    <CodeBlock
      lines={lines}
      path={place.file}
      activeLine={place.line}
      scrollToActive={false}
      column={opened?.column}
      span={opened?.span}
    />
  );
}
