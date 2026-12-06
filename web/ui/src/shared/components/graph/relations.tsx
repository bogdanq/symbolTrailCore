import { Popover } from "@base-ui/react/popover";
import { useMemo } from "react";
import { surface } from "@/shared/constants/surface";
import { cn } from "@/shared/utils/cn";
import { formatNumber } from "@/shared/utils/format";
import {
  EDGE_DIRECTIONS,
  edgeDirection,
  type EdgeDirection,
} from "./edge-directions";
import { describeEdge, NESTING_LABEL } from "./edge-label";
import type { CanvasEdge, CanvasNode } from "./types";

function relationGroups(
  selected: string,
  edges: readonly CanvasEdge[],
  labels: ReadonlyMap<string, string>,
) {
  const groups: Record<EdgeDirection | "parent", CanvasEdge[]> = {
    in: [],
    out: [],
    both: [],
    parent: [],
  };

  for (const edge of edges) {
    const direction = edgeDirection(edge, selected);

    if (direction === null || !labels.has(edge.from) || !labels.has(edge.to))
      continue;

    groups[edge.kind === "parent" ? "parent" : direction].push(edge);
  }

  return [
    { ...EDGE_DIRECTIONS.in, edges: groups.in },
    { ...EDGE_DIRECTIONS.out, edges: groups.out },
    { ...EDGE_DIRECTIONS.both, edges: groups.both },
    { label: NESTING_LABEL, color: "#475569", edges: groups.parent },
  ].filter(({ edges }) => edges.length > 0);
}

export function GraphRelations({
  selected,
  nodes,
  edges,
}: {
  selected: string;
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
}) {
  const catalog = useMemo(() => {
    const labels = new Map<string, string>();

    for (const { id, label } of nodes) {
      if (!labels.has(id)) labels.set(id, label);
    }

    return labels;
  }, [nodes]);

  const groups = useMemo(
    () =>
      relationGroups(
        selected,
        edges,
        catalog,
      ),
    [catalog, edges, selected],
  );

  const count = groups.reduce((total, group) => total + group.edges.length, 0);

  if (count === 0) return null;

  return (
    <Popover.Root>
      <Popover.Trigger
        className={cn(surface.control, "h-7 border-transparent px-2 py-0")}
      >
        Связи{" "}
        <span className="text-gray-500 tabular-nums">
          {formatNumber(count)}
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="bottom"
          align="end"
          sideOffset={6}
          className="z-50"
        >
          <Popover.Popup
            className={cn(
              surface.panel,
              "max-h-64 max-w-[min(22rem,calc(100vw-2rem))] overflow-auto p-3",
            )}
          >
            <Popover.Title className="text-[13px] font-semibold break-words">
              Связи · {catalog.get(selected)}
            </Popover.Title>
            {groups.map(({ label, color, edges }) => (
              <section key={label} aria-label={label} className="mt-2">
                <h3
                  className="text-xs font-medium capitalize"
                  style={{ color }}
                >
                  {label} · {formatNumber(edges.length)}
                </h3>
                <ul className="mt-1 space-y-1">
                  {edges.map((edge, index) => {
                    const other = edge.from === selected ? edge.to : edge.from;

                    return (
                      <li key={index} className="text-[13px] break-words">
                        <span title={other}>{catalog.get(other)}</span>{" "}
                        <span className="font-mono text-[11px] text-gray-600">
                          {describeEdge(edge)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
