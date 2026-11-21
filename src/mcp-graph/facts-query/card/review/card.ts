/** review: полный сырой diff и внешние адреса с ограниченным контекстом. */
import type { QuerySource } from "../../../types.ts";
import { withCardSources } from "../shared/source.ts";
import type { ReviewArgs } from "./args.ts";
import { renderReview } from "./context.ts";
import { reviewSelection } from "./selection.ts";

export function reviewCard(src: QuerySource, args: ReviewArgs): string {
  if (!args.files.length) return "Укажи files";

  return withCardSources(() => renderReview(src, reviewSelection(src, args)));
}
