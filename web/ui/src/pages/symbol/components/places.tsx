import { useMemo } from "react";
import { fetchPlaces } from "@/api/symbols/client";
import {
  SYMBOL_PLACE_ROLES,
  type SymbolPlace,
  type SymbolPlacesPage,
} from "@/api/symbols/types";
import { CodeBlock } from "@/shared/components/code-block";
import { Pager } from "@/shared/components/pager";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { surface } from "@/shared/constants/surface";
import { useSlicePage } from "@/shared/hooks/use-slice-page";
import { formatNumber } from "@/shared/utils/format";
import { openedOnLine } from "@/shared/utils/opened";
import { windowLines } from "@/shared/utils/window";
import type { SymbolListBody } from "../types/page";
import { groupPlaces } from "../utils/view";

const PLACE_ROLE_LABELS = {
  decl: { name: "объявление", count: "объявлений" },
  type: { name: "ссылка на тип", count: "ссылок на тип" },
  ref: { name: "ссылка на значение", count: "ссылок на значение" },
  call: { name: "вызов", count: "вызовов" },
} satisfies Record<SymbolPlace["role"], { name: string; count: string }>;

export function usePlaces(body: SymbolListBody, enabled: boolean) {
  const { world, repo, decl } = body;

  return useSlicePage<SymbolPlace, SymbolPlacesPage>(
    ["slices", "symbol-places", world, repo, decl.file, decl.symbol],
    (page, size) =>
      fetchPlaces(
        world,
        repo,
        decl.file,
        decl.symbol,
        page,
        size,
      ),
    enabled,
  );
}

export function PlacesSummary({
  counts,
  id,
}: {
  counts: SymbolPlacesPage["roleCounts"];
  id: string;
}) {
  const roles = SYMBOL_PLACE_ROLES.filter((role) => counts[role] > 0);

  return (
    <span id={id} className="flex flex-wrap gap-1">
      {roles.length === 0 ? (
        <span className={surface.badge}>мест нет</span>
      ) : (
        roles.map((role) => (
          <span key={role} className={surface.badge}>
            {PLACE_ROLE_LABELS[role].count}{" "}
            <span className="font-semibold tabular-nums text-gray-900">
              {formatNumber(counts[role])}
            </span>
          </span>
        ))
      )}
    </span>
  );
}

export function Places({ model }: { model: ReturnType<typeof usePlaces> }) {
  const groups = useMemo(() => groupPlaces(model.items), [model.items]);

  if (model.status === "pending") return <ScreenSkeleton />;

  if (model.status === "error")
    return <QueryError error={model.error} onRetry={model.onRetry} />;

  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <section
          key={`${group.role}:${group.form}`}
          className="flex flex-col gap-2"
        >
          <h3 className="text-[13px] font-medium text-gray-900">
            {group.form}
            <span className="font-normal text-gray-500">
              {" · "}
              {PLACE_ROLE_LABELS[group.role].name}
            </span>
          </h3>
          {group.places.map((place) => (
            <PlaceWindow key={place.id} place={place} />
          ))}
        </section>
      ))}
      <Pager {...model} total={model.total ?? 0} />
    </div>
  );
}

function PlaceWindow({ place }: { place: SymbolPlace }) {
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
    <div className="overflow-auto rounded-md border border-gray-200">
      {place.viaType && (
        <p className="px-2 pt-1 text-[13px] text-gray-500">Через поле типа</p>
      )}

      <CodeBlock
        lines={lines}
        path={place.file}
        activeLine={place.line}
        column={opened?.column}
        span={opened?.span}
      />
    </div>
  );
}
