export type FlowNodeType = "repo" | "file" | "symbol";

const ROLE_PAINT = {
  idle: { color: 0x0ea5e9, label: "#111827" },
  selected: { color: 0x2563eb, label: "#1d4ed8" },
  hovered: { color: 0x475569, label: "#334155" },
  neighbor: { color: 0x475569, label: "#334155" },
  dim: { color: 0xcbd5e1, label: "#64748b" },
} as const;

export type FlowRole = keyof typeof ROLE_PAINT;

export function flowNode(role: FlowRole) {
  return ROLE_PAINT[role];
}
