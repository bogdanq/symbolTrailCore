import type { GraphCanvasProps } from "../types";

export function graphProps(
  overrides: Partial<GraphCanvasProps> = {},
): GraphCanvasProps {
  return {
    layout: "graph",
    nodes: [],
    edges: [],
    selected: null,
    onSelect: () => {},
    ...overrides,
  };
}

export function largeGraph(): GraphCanvasProps {
  return graphProps({
    nodes: Array.from({ length: 1000 }, (_, index) => ({
      id: `node-${index}`,
      label: `node-${index}`,
      type: "symbol",
      file: `file-${Math.floor(index / 4)}.ts`,
    })),
    edges: [
      { from: "node-499", to: "node-500" },
      { from: "node-500", to: "node-501" },
    ],
  });
}

export function circleGraph(
  onSelect: (id: string) => void = () => {},
): GraphCanvasProps {
  return graphProps({
    nodes: [
      { id: "repo", label: "repo", type: "repo" },
      {
        id: "app:file.ts",
        label: "file.ts",
        type: "file",
        file: "src/file.ts",
      },
      {
        id: "app:symbol",
        label: "symbol",
        type: "symbol",
        file: "src/file.ts",
      },
    ],
    edges: [{ from: "app:symbol", to: "app:file.ts", cycle: true }],
    onSelect,
  });
}

export function nestedGraph(
  layout: GraphCanvasProps["layout"],
): GraphCanvasProps {
  return graphProps({
    layout,
    nodes: [
      {
        id: "project:one",
        label: "one",
        type: "symbol",
        file: "src/feature/a.ts",
      },
      {
        id: "project:two",
        label: "two",
        type: "symbol",
        file: "src/feature/a.ts",
      },
      {
        id: "project:three",
        label: "three",
        type: "symbol",
        file: "src/feature/b.ts",
      },
    ],
    edges: [{ from: "project:one", to: "project:three" }],
    heat: [
      {
        id: "project:src/feature/a.ts",
        label: "a.ts",
        lines: 100,
        shas: 2,
        size: 500,
      },
      {
        id: "project:src/feature/b.ts",
        label: "b.ts",
        lines: 50,
        shas: 1,
        size: 300,
      },
    ],
  });
}

export function deepGraph(): GraphCanvasProps {
  const nodes: GraphCanvasProps["nodes"] = ["file.ts", "other.ts"].map(
    (label) => ({
      id: `project:src/a/b/c/d/e/f/g/h/${label}`,
      label,
      type: "file",
      file: `src/a/b/c/d/e/f/g/h/${label}`,
    }),
  );

  return graphProps({
    layout: "folders",
    nodes,
    edges: [{ from: nodes[0].id, to: nodes[1].id }],
  });
}
