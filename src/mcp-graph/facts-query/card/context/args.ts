import type { CardQuery } from "../../../tool-input.ts";

export type ContextArgs = Omit<CardQuery<"context">, "direction" | "more"> & {
  direction?: CardQuery<"context">["direction"];
  more?: string;
};
