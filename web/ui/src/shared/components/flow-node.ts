export type FlowNodeType = "repo" | "file" | "symbol";

export type FlowRole = "idle" | "dim" | "selected" | "in" | "out" | "both";

const MUTED: Record<FlowNodeType, [number, number, number]> = {
  repo: [107 / 255, 114 / 255, 128 / 255],
  file: [100 / 255, 116 / 255, 139 / 255],
  symbol: [84 / 255, 94 / 255, 138 / 255],
};

const ROLE_COLOR: Record<Exclude<FlowRole, "idle">, [number, number, number]> = {
  selected: [37 / 255, 99 / 255, 235 / 255],
  in: [180 / 255, 83 / 255, 9 / 255],
  out: [15 / 255, 118 / 255, 110 / 255],
  both: [109 / 255, 40 / 255, 217 / 255],
  dim: [156 / 255, 163 / 255, 175 / 255],
};

const ROLE_SCALE: Record<FlowRole, number> = {
  idle: 1,
  dim: 1,
  selected: 1.28,
  in: 1.12,
  out: 1.12,
  both: 1.12,
};

const ROLE_LABEL: Record<FlowRole, string> = {
  idle: "#111827",
  dim: "#9ca3af",
  selected: "#1d4ed8",
  in: "#b45309",
  out: "#0f766e",
  both: "#6d28d9",
};

export function flowNode(input: { label: string; type: FlowNodeType; role: FlowRole }): {
  color: [number, number, number];
  scale: number;
  label: string;
} {
  if (input.role === "idle") {
    return {
      color: MUTED[input.type],
      scale: ROLE_SCALE.idle,
      label: ROLE_LABEL.idle,
    };
  }

  return {
    color: ROLE_COLOR[input.role],
    scale: ROLE_SCALE[input.role],
    label: ROLE_LABEL[input.role],
  };
}
