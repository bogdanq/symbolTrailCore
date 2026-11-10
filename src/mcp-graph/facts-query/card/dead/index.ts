/** Публичный вход dead: полный набор, адресная страница и ограниченный контекст. */
import type { QuerySource } from "../../../types.ts";
import { withCardSources } from "../shared/source.ts";
import { loadDead, type DeadArgs } from "./model.ts";
import { loadDeadPage } from "./page.ts";
import { printDeadCatalog, printDeadUsages } from "./rows.ts";
import { deadHeader, renderDeadPage } from "./context.ts";
import { possibleUsageSections } from "../shared/candidates.ts";

export type { DeadArgs } from "./model.ts";

export function deadCard(src: QuerySource, args: DeadArgs): string {
  return withCardSources(() => {
    const model = loadDead(src, args);

    if ("error" in model) return model.error;

    if (model.kind === "skipped") return "";

    const header = deadHeader(
      src,
      args,
      model,
    );

    if (model.kind === "catalog") {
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
    }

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
        printDeadUsages(
          src,
          model.of.name,
          page.sites,
          context,
          model.of.repo,
        ),
      possibleUsageSections(src, page.start === 0 ? model.possible : []),
    );
  });
}
