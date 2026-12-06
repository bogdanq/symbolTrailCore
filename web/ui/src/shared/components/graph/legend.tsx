import { Collapsible } from "@base-ui/react/collapsible";
import { useMemo } from "react";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { DECL_TYPE_LABELS } from "./decl-types";
import { EDGE_DIRECTIONS } from "./edge-directions";
import type { CanvasNode, GraphCanvasProps } from "./types";

function typeLegend(nodes: readonly CanvasNode[]): Map<string, string> {
  const entries = new Map<string, string>();
  const kinds = new Set<NonNullable<CanvasNode["declKind"]>>();

  for (const { declKind: kind } of nodes) {
    if (kind === undefined || kinds.has(kind)) continue;

    kinds.add(kind);
    const { prefix, meaning } = DECL_TYPE_LABELS[kind];
    const previous = entries.get(prefix);

    entries.set(
      prefix,
      previous === undefined ? meaning : `${previous} / ${meaning}`,
    );
  }

  return entries;
}

export function GraphLegend({
  layout,
  trace,
  nodes,
}: {
  layout: GraphCanvasProps["layout"];
  trace?: GraphCanvasProps["trace"];
  nodes: readonly CanvasNode[];
}) {
  const types = useMemo(() => typeLegend(nodes), [nodes]);

  return (
    <Collapsible.Root
      defaultOpen
      className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-col-reverse items-start"
    >
      <Collapsible.Trigger
        aria-label="Легенда графа"
        className={cn(
          surface.control,
          "group pointer-events-auto relative inline-flex h-6 w-9 cursor-pointer items-center justify-center p-0",
          "data-panel-open:-mt-px data-panel-open:rounded-t-none",
        )}
      >
        <span
          aria-hidden="true"
          className="size-1.5 -rotate-135 border-r border-b group-data-panel-open:rotate-45"
        />
      </Collapsible.Trigger>
      <Collapsible.Panel
        className={cn(
          surface.panel,
          "flex flex-col gap-1 rounded-bl-none px-3 py-2 text-[13px] text-gray-700",
        )}
      >
        {layout === "heat" ? (
          <>
            <p>размер — строки (байты, если blame пуст)</p>
            <p>цвет — коммиты</p>
          </>
        ) : (
          <>
            <ul
              aria-label="Цвета связей"
              className="flex max-w-56 flex-wrap gap-x-3 gap-y-0.5"
            >
              {Object.values(EDGE_DIRECTIONS).map(({ color, label }) => (
                <li key={label} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="font-mono"
                    style={{ color }}
                  >
                    →
                  </span>
                  {label}
                </li>
              ))}
            </ul>

            {trace && (
              <p className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="w-3 border-t border-dashed border-gray-500"
                />
                вложенность
              </p>
            )}

            {types.size > 0 && (
              <ul
                aria-label="Обозначения типов вершин"
                className="mt-1 flex max-w-56 flex-wrap gap-x-3 gap-y-0.5 border-t border-gray-200 pt-1 text-[11px]"
              >
                {[...types].map(([prefix, meaning]) => (
                  <li key={prefix} className="whitespace-nowrap">
                    <strong className="font-mono font-bold">{prefix}</strong>{" "}
                    {meaning}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}
