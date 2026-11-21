import type { OutEdge } from "../types.ts";

export const ALL_SPECIFIERS = "*";

export type SpecifierEdge = Pick<OutEdge, "specifiers" | "line" | "nameLine">;

export type EdgeDetails = Omit<OutEdge, "to">;

export type EdgeInput = EdgeDetails & { file: string };

export type EdgeIdentity = Omit<EdgeInput, "specifiers" | "nameLine">;
