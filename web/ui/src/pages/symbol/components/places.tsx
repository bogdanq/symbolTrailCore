import { useMemo } from "react";
import { fetchPlaces } from "@/api/symbols/client";
import type { SymbolPlace } from "@/api/symbols/types";
import { CodeBlock } from "@/shared/components/code-block";
import { Pager } from "@/shared/components/pager";
import { QueryError } from "@/shared/components/query-error";
import { ScreenSkeleton } from "@/shared/components/screen-state";
import { useSlicePage } from "@/shared/hooks/use-slice-page";
import { openedOnLine } from "@/shared/utils/opened";
import { windowLines } from "@/shared/utils/window";
import type { SymbolListBody } from "../types/page";
import { groupPlaces } from "../utils/view";

export function Places({ body }: { body: SymbolListBody }) {
  const { world, repo, decl } = body;

  const model = useSlicePage<SymbolPlace>(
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
  );

  const groups = useMemo(() => groupPlaces(model.items), [model.items]);

  if (model.status === "pending") return <ScreenSkeleton />;

  if (model.status === "error")
    return <QueryError error={model.error} onRetry={model.onRetry} />;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] text-gray-500">мест: {model.total}</p>
      {model.total === 0 ? (
        <p className="text-[13px] text-gray-500">нет</p>
      ) : null}
      {groups.map((group) => (
        <section key={group.form} className="flex flex-col gap-2">
          <h3 className="text-[13px] font-medium text-gray-900">
            {group.form}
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
  );

  return (
    <div className="overflow-auto rounded-md border border-gray-200">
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
