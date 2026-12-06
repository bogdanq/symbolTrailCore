/** Публичный вход find: модель, выбор страницы и представление результата. */
import type { QuerySource } from "../../../types.ts";
import { attachSnippetsIndex } from "../../shared.ts";
import { cachedModelAsync } from "../../model-cache.ts";
import { columnOf, formatLoc } from "../shared/index.ts";
import { withCardSources } from "../shared/source.ts";
import { renderCardTemplate } from "../shared/template.ts";
import { callersCard } from "../callers/index.ts";
import { loadFind, type FindArgs, type FindModel } from "./model.ts";
import { loadFindPage } from "./page.ts";
import { findMetadataSections } from "./metadata.ts";
import { findPointSections } from "./points.ts";
import { candidateSections } from "../shared/candidates.ts";
import {
  findListTemplate,
  findPointTemplate,
  findPointProfiles,
} from "./template.ts";

export type { FindArgs } from "./model.ts";

export function findCard(src: QuerySource, args: FindArgs): Promise<string> {
  return withCardSources(() => renderFindCard(src, args));
}

async function renderFindCard(
  src: QuerySource,
  args: FindArgs,
): Promise<string> {
  const model = await cachedModelAsync(
    src,
    "find",
    args,
    () => loadFind(src, args),
  );

  if ("error" in model) return model.error;

  const single = renderSingleFind(
    src,
    args,
    model,
  );

  if (single !== undefined) return single;

  return renderFindList(
    src,
    args,
    model,
  );
}

function renderSingleFind(
  src: QuerySource,
  args: FindArgs,
  model: FindModel,
): string | undefined {
  if (
    args.more?.trim() ||
    args.raw ||
    args.column != null ||
    model.options.annotated ||
    model.hits.length !== 1
  )
    return undefined;

  const hit = model.hits[0];

  if (!hit) return undefined;

  if (hit.symbol && hit.role === "decl") {
    return callersCard(src, {
      file: hit.file,
      symbol: hit.symbol,
      line: hit.line,
      repo: hit.repo ?? args.repo,
    });
  }

  if (hit.symbol) return undefined;

  return renderCardTemplate(findPointTemplate, {
    location: formatLoc(
      hit.file,
      hit.line,
      columnOf(src, hit),
    ),
    role: hit.role,
    name: hit.name,
    repo: hit.repo,
  });
}

function renderFindList(
  src: QuerySource,
  args: FindArgs,
  model: FindModel,
): string {
  const page = loadFindPage(
    src,
    args,
    model,
  );

  const points = page.sites.map((hit) => ({ ...hit }));

  if (model.options.snippets)
    attachSnippetsIndex(
      src,
      points,
      ["snippet"],
    );

  const profile =
    model.options.atLine || model.options.annotated || Boolean(args.raw)
      ? findPointProfiles.named
      : findPointProfiles.usages;

  return renderCardTemplate(findListTemplate, {
    total: page.total,
    files: page.files,
    summary: page.summary,
    notes: page.notes,
    metadata: findMetadataSections(
      src,
      args,
      points,
    ),
    points: findPointSections(
      src,
      points,
      profile.keepNames,
    ),
    candidates: candidateSections(src, points),
    tail: page.tail,
  });
}
