/** Карточка cycles: рёбра SCC текстом. */
import { importCyclesQuery, repoCyclesQuery } from "./query.ts";
import type { FactSite, QuerySource } from "../types.ts";
import { cachedModel } from "../facts-query/model-cache.ts";
import {
  CARD_ALL,
  columnOf,
  type SitePrint,
} from "../facts-query/card/shared/index.ts";
import { renderCardTemplate } from "../facts-query/card/shared/template.ts";
import { cyclesFileTemplate, cyclesRepoTemplate } from "./template.ts";

export type CyclesArgs = {
  file?: string;
  repo?: string;
  /** `"repo"` — цикл на уровне снимков, не файлов. Нет ключа — файловый SCC. */
  scope?: string;
  more?: string;
};

export function cyclesCard(src: QuerySource, args: CyclesArgs): string {
  if (args.scope === "repo") return repoCyclesCard(src, args);

  const env = cachedModel(
    src,
    "cycles",
    args,
    () =>
      importCyclesQuery(src, {
        file: args.file,
        repo: args.repo,
        limit: CARD_ALL,
      }),
  );

  if (env.error) return env.error;

  return renderCardTemplate(cyclesFileTemplate, {
    total: env.total ?? env.sites.length,
    sites: env.sites.map((site) => cyclePlace(src, site)),
  });
}

function repoCyclesCard(src: QuerySource, args: CyclesArgs): string {
  const env = cachedModel(
    src,
    "cycles-repo",
    args,
    () => repoCyclesQuery(src),
  );

  if (env.error) return env.error;

  return renderCardTemplate(cyclesRepoTemplate, {
    total: env.total ?? env.sites.length,
    sites: env.sites,
  });
}

function cyclePlace(src: QuerySource, site: FactSite): SitePrint {
  const toRepo = site.origin?.repo;
  const cross = Boolean(toRepo && toRepo !== site.repo);
  const column = site.line != null ? columnOf(src, site) : undefined;
  const form = `→ ${site.name}`;
  const parent = cross ? `repo ${toRepo}` : undefined;

  return {
    ...(site.repo ? { repo: site.repo } : {}),
    file: site.file,
    ...(site.line != null ? { line: site.line } : {}),
    ...(column != null ? { column } : {}),
    role: "edge",
    name: site.name,
    form,
    ...(parent ? { parent } : {}),
    single: parent ? `${form} ${parent}` : form,
  };
}
