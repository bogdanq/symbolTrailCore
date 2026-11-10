/** Карточка callers: символ (роли, метрика, read у типа, git/similar/test, more). */
import type { QuerySource } from "../../../types.ts";
import { cachedModel } from "../../model-cache.ts";
import { columnOf, formatLoc, oneLine } from "../shared/index.ts";
import type { CallersArgs } from "./args.ts";
import { loadCallerModel, type CallerModel } from "./model.ts";
import {
  withCardSources,
  declarationEnd,
  declarationSignature,
  indexedDeclaration,
} from "../shared/source.ts";
import { fileCard } from "./file.ts";
import { prefetchDeclarations } from "../../../store";
import { loadCallerPage } from "./page.ts";
import { renderCallerPage } from "./context.ts";
import { libSourceText } from "../shared/lines.ts";
import type { CallerHeading } from "./template.ts";
import { selectedCandidate } from "../shared/candidate-selection.ts";

export function callersCard(src: QuerySource, args: CallersArgs): string {
  return withCardSources(() => renderCallersCard(src, args));
}

function renderCallersCard(src: QuerySource, args: CallersArgs): string {
  if (!args.symbol) return fileCard(src, args);

  const candidate = selectedCandidate(args.more);

  const model = cachedModel(
    src,
    "callers",
    { ...args, candidate: candidate && { ...candidate, scope: undefined } },
    () => loadCallerModel(src, args),
  );

  if ("error" in model) return model.error;

  const page = loadCallerPage(
    src,
    args,
    model,
  );

  const { metric, total, files } = page;
  const declaration = callerHeading(src, model);

  return renderCallerPage(
    src,
    model,
    page,
    { declaration, metric, total, files },
  );
}

function callerHeading(
  src: QuerySource,
  model: CallerModel,
): CallerHeading["declaration"] {
  const { of, declKind } = model;

  if (of.symbol)
    prefetchDeclarations(src, [
      { file: of.file, symbol: of.symbol, repo: of.repo },
    ]);

  const declaration = of.symbol
    ? indexedDeclaration(src, {
        file: of.file,
        symbol: of.symbol,
        repo: of.repo,
      })
    : undefined;

  const headSig = oneLine(
    (declaration && declarationSignature(src, declaration)) ||
      of.signature ||
      declKind ||
      of.role,
  );

  const headLoc = formatLoc(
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

  const librarySource = model.library && libSourceText({ lib: model.library });
  const imported = declaration?.fact.importBinding;

  return {
    name: of.name,
    location: headLoc,
    repo: of.repo,
    signature: headSig,
    librarySource,
    imported: imported
      ? { source: imported.source, name: imported.importedName }
      : undefined,
  };
}
