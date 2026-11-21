export type FlowNodeType = "repo" | "file" | "symbol";

const ROLE_PAINT = {
  idle: { color: [14 / 255, 165 / 255, 233 / 255], scale: 1, label: "#111827" },
  selected: {
    color: [37 / 255, 99 / 255, 235 / 255],
    scale: 1.36,
    label: "#1d4ed8",
  },
  in: { color: [180 / 255, 83 / 255, 9 / 255], scale: 1.16, label: "#b45309" },
  out: {
    color: [15 / 255, 118 / 255, 110 / 255],
    scale: 1.16,
    label: "#0f766e",
  },
  both: {
    color: [109 / 255, 40 / 255, 217 / 255],
    scale: 1.16,
    label: "#6d28d9",
  },
  dim: { color: [199 / 255, 210 / 255, 254 / 255], scale: 1, label: "#818cf8" },
} satisfies Record<
  string,
  { color: [number, number, number]; scale: number; label: string }
>;

export type FlowRole = keyof typeof ROLE_PAINT;

export function flowNode(input: {
  label: string;
  type: FlowNodeType;
  role: FlowRole;
}): {
  color: [number, number, number];
  scale: number;
  label: string;
} {
  return { ...ROLE_PAINT[input.role] };
}
