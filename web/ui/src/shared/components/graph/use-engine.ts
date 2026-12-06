import { useLayoutEffect, useRef, useState } from "react";
import type { GraphCanvasProps } from "./types";
import { CanvasEngine } from "./engine";

type EngineStatus = "loading" | "ready" | "error";

export function useGraphEngine({
  layout,
  nodes,
  edges,
  heat,
  trace,
  selected,
  onSelect,
}: GraphCanvasProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<CanvasEngine | null>(null);
  const selectRef = useRef(onSelect);
  const [started, setStarted] = useState(false);
  const [status, setStatus] = useState<EngineStatus>("loading");

  selectRef.current = onSelect;

  useLayoutEffect(() => {
    // Индикатор должен попасть в кадр до синхронной подготовки графа.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setStarted(true));
    });

    return () => cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    if (!started) return;

    const root = rootRef.current;
    const labels = labelsRef.current;

    if (root === null || labels === null) {
      return;
    }

    try {
      const engine = new CanvasEngine(
        root,
        labels,
        (id) => selectRef.current(id),
        () => setStatus("ready"),
      );

      engineRef.current = engine;

      return () => {
        engine.dispose();
        engineRef.current = null;
      };
    }

    catch {
      setStatus("error");
    }
  }, [started]);

  useLayoutEffect(() => {
    engineRef.current?.setSelected(selected);
  }, [selected, started]);

  useLayoutEffect(() => {
    engineRef.current?.setData({
      layout,
      nodes,
      edges,
      heat: heat ?? [],
      trace,
    });
  }, [layout, nodes, edges, heat, trace, started]);

  return { rootRef, labelsRef, engineRef, status };
}
