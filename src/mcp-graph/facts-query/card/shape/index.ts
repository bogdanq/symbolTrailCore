/** Публичный вход shape: полный набор, точная страница и ограниченный контекст. */
import type { QuerySource } from "../../../types.ts";
import { cachedModel } from "../../model-cache.ts";
import { withCardSources } from "../shared/source.ts";
import type { ShapeArgs } from "./args.ts";
import { loadShape } from "./model.ts";
import { loadShapePage } from "./page.ts";
import { renderShapePage } from "./context.ts";

export type { ShapeArgs } from "./args.ts";

export function shapeCard(src: QuerySource, args: ShapeArgs): string {
  return withCardSources(() => {
    const model = cachedModel(
      src,
      "shape",
      args,
      () => loadShape(src, args),
    );

    if ("error" in model) return model.error;

    const page = loadShapePage(
      src,
      args,
      model,
    );

    return renderShapePage(
      src,
      page,
      args,
    );
  });
}
