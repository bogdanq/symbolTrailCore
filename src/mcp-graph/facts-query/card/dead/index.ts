/** Публичный вход dead: каталог кандидатов по обязательному пути. */
import type { QuerySource } from "../../../types.ts";
import { withCardSources } from "../shared/source.ts";
import { loadDead, type DeadArgs } from "./model.ts";
import { loadDeadPage } from "./page.ts";
import { printDeadCatalog } from "./rows.ts";
import { deadHeader, renderDeadPage } from "./context.ts";

export type { DeadArgs } from "./model.ts";

export function deadCard(src: QuerySource, args: DeadArgs): string {
  return withCardSources(() => {
    const model = loadDead(src, args);

    if ("error" in model) return model.error;

    const header = deadHeader(args, model);

    const page = loadDeadPage(
      src,
      args,
      model.rows,
    );

    return renderDeadPage(
      src,
      page,
      header,
      (context) =>
        printDeadCatalog(
          src,
          page.sites,
          context,
        ),
    );
  });
}
