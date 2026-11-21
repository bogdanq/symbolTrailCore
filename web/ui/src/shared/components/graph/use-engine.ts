import { useLayoutEffect, useRef } from "react";
import type { GraphCanvasProps } from "./types";
import { CanvasEngine } from "./engine";

export function useGraphEngine({
  layout,
  nodes,
  edges,
  heat,
  selected,
  onSelect,
}: GraphCanvasProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<CanvasEngine | null>(null);
  const selectRef = useRef(onSelect);

  selectRef.current = onSelect;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const labels = labelsRef.current;

    if (root === null || labels === null) {
      return;
    }

    const engine = new CanvasEngine(
      root,
      labels,
      (id) => {
        selectRef.current(id);
      },
    );

    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    engineRef.current?.setSelected(selected);
  }, [selected]);

  useLayoutEffect(() => {
    engineRef.current?.setData({
      layout,
      nodes,
      edges,
      heat: heat ?? [],
    });
  }, [layout, nodes, edges, heat]);

  return { rootRef, labelsRef, engineRef };
}
