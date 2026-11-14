import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import type { GraphCanvasProps } from "./types";

export function GraphLegend({
  layout,
}: {
  layout: GraphCanvasProps["layout"];
}) {
  return (
    <>
      {layout !== "heat" && (
        <div
          className={cn(
            surface.panel,
            "pointer-events-none absolute bottom-3 left-3 z-10",
            "flex flex-col gap-1 px-3 py-2 text-[13px] text-gray-700",
          )}
        >
          <p className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-amber-700" />
            входящие (кто импортирует)
          </p>
          <p className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-teal-700" />
            исходящие (кого импортирует)
          </p>
          <p className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-violet-700" />
            в обе стороны
          </p>
        </div>
      )}

      {layout === "heat" && (
        <div
          className={cn(
            surface.panel,
            "pointer-events-none absolute bottom-3 left-3 z-10",
            "space-y-1 px-3 py-2 text-[13px] text-gray-700",
          )}
        >
          <p>размер — строки (байты, если blame пуст)</p>
          <p>цвет — коммиты</p>
        </div>
      )}
    </>
  );
}
