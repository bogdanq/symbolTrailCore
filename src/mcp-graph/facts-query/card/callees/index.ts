/** Публичный вход callees: модель, адресная страница и ограниченный контекст. */
import type { QuerySource } from "../../../types.ts";
import { cachedModel } from "../../model-cache.ts";
import { columnOf, formatLoc, oneLine } from "../shared/index.ts";
import {
  withCardSources,
  declarationEnd,
  declarationSignature,
  indexedDeclaration,
} from "../shared/source.ts";
import { loadCallees, type CalleesArgs } from "./model.ts";
import { loadCalleesPage } from "./page.ts";
import { renderCalleesPage } from "./context.ts";

export type { CalleesArgs } from "./model.ts";

export function calleesCard(src: QuerySource, args: CalleesArgs): string {
  return withCardSources(() => renderCalleesCard(src, args));
}

function renderCalleesCard(src: QuerySource, args: CalleesArgs): string {
  const model = cachedModel(
    src,
    "callees",
    args,
    () => loadCallees(src, args),
  );

  if ("error" in model) return model.error;

  const of = model.of;

  const declaration = of.symbol
    ? indexedDeclaration(src, {
        file: of.file,
        symbol: of.symbol,
        repo: of.repo,
      })
    : undefined;

  const location = formatLoc(
    of.file,
    of.line,
    columnOf(src, {
      file: of.file,
      line: of.line,
      name: of.name,
      repo: of.repo,
    }),
    declaration && declarationEnd(src, declaration),
  );

  const signature = oneLine(
    (declaration && declarationSignature(src, declaration)) ||
      of.signature ||
      of.role,
  );

  const page = loadCalleesPage(
    src,
    args,
    model,
  );

  return renderCalleesPage(
    src,
    model,
    page,
    declaration,
    {
      declaration: {
        name: of.name,
        location,
        repo: of.repo,
        signature,
      },
      returnText: of.returnText,
      callers: model.metric
        ? { total: model.metric.fanIn, tests: model.metric.testCall }
        : undefined,
    },
  );
}
