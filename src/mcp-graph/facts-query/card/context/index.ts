/** Карточка объявлений и связей символа. */
import { prefetchDeclarations } from "../../../store/index.ts";
import type { DeclRow, QuerySource } from "../../../types.ts";
import { returnTextOf } from "../../graph/boundary.ts";
import { candidateSections } from "../shared/candidates.ts";
import { declarationColumn } from "../shared/column.ts";
import {
  columnOf,
  formatLoc,
  oneLine,
  repoSectionLines,
} from "../shared/index.ts";
import { libSourceText } from "../shared/lines.ts";
import {
  declarationEnd,
  declarationSignature,
  indexedDeclaration,
  withCardSources,
} from "../shared/source.ts";
import { separatedBlocks } from "../shared/template.ts";
import { fileCard } from "./file.ts";
import type { ContextArgs } from "./args.ts";
import { callerMetadata } from "./metadata.ts";
import { loadContextModel, type ContextModel } from "./model.ts";
import { loadContextPage } from "./page.ts";
import { contextPlaceLines } from "./places.ts";
import { contextSourceSections } from "./sources.ts";

export function contextCard(src: QuerySource, args: ContextArgs): string {
  const query = { ...args, direction: args.direction ?? "both" } as const;

  return withCardSources(() => {
    if (!args.symbol && query.direction !== "incoming")
      return fileCard(src, query);

    const model = loadContextModel(src, query);

    if ("error" in model) return model.error;

    return renderContext(
      src,
      query,
      model,
    );
  });
}

function selectedDeclaration(src: QuerySource, { of }: ContextModel) {
  if (!of.symbol) return undefined;

  const address = { file: of.file, symbol: of.symbol, repo: of.repo };
  prefetchDeclarations(src, [address]);

  return indexedDeclaration(src, address);
}

function declarationHeading(
  src: QuerySource,
  { of, declKind, library }: ContextModel,
  declaration: DeclRow | undefined,
) {
  const location = formatLoc(
    of.file,
    of.line,
    declaration
      ? declarationColumn(src, declaration)
      : columnOf(src, {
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
      declaration?.fact.declKind ||
      declKind ||
      of.role,
  );

  const imported = declaration?.fact.importBinding;

  return {
    name: of.name,
    location,
    repo: of.repo,
    signature,
    librarySource: library && libSourceText({ lib: library }),
    imported: imported
      ? { source: imported.source, name: imported.importedName }
      : undefined,
  };
}

function renderContext(
  src: QuerySource,
  args: ContextArgs,
  model: ContextModel,
): string {
  const { of, choices } = model;
  const declaration = selectedDeclaration(src, model);

  const heading = declarationHeading(
    src,
    model,
    declaration,
  );

  const returnText = of.returnText ?? returnTextOf(heading.signature);

  const head = [
    `context ${heading.name} ${heading.location}${heading.repo ? ` repo ${heading.repo}` : ""}`,
    heading.signature,
  ];

  if (returnText) head.push(`return ${returnText.replace(/^:\s*/, "")}`);

  if (heading.librarySource) head.push(heading.librarySource);

  if (heading.imported)
    head.push(
      `source ${oneLine(heading.imported.source)} · ${heading.imported.name}`,
    );

  if (choices) {
    return [
      ...head,
      ...model.notes,
      ...repoSectionLines(
        candidateSections(src, [choices]),
        true,
        of.repo,
      ),
    ].join("\n");
  }

  const page = loadContextPage(
    src,
    args,
    model,
  );

  const { incoming, possible, outgoing, metric } = page;
  const consumers = [...(incoming?.sites ?? []), ...(possible?.sites ?? [])];

  const metadata = callerMetadata(
    src,
    model,
    model.sites,
  );

  const sources = contextSourceSections(
    src,
    model,
    consumers,
    args.direction === "both" ||
      (args.direction === "outgoing" && page.start === 0)
      ? declaration
      : undefined,
  );

  const sections = separatedBlocks(
    incoming
      ? [
          `incoming ${incoming.total} files=${incoming.files}`,
          ...contextPlaceLines(
            src,
            incoming.sites,
            of,
            "incoming",
          ),
        ]
      : [],
    possible?.total
      ? [
          `possible incoming ${possible.total}`,
          ...contextPlaceLines(
            src,
            possible.sites,
            of,
            "possible incoming",
          ),
        ]
      : [],
    outgoing
      ? [
          `outgoing ${outgoing.total}`,
          ...contextPlaceLines(
            src,
            outgoing.sites,
            of,
            "outgoing",
          ),
        ]
      : [],
    repoSectionLines(
      candidateSections(src, page.outgoingCandidates ?? []),
      true,
      of.repo,
    ),
    repoSectionLines(
      [...sources, ...metadata.sections],
      true,
      of.repo,
    ),
  );

  return [
    ...head,
    `fanIn=${metric.fanIn} fanOut=${metric.fanOut} testCall=${metric.testCall} fragilityCallers=${metric.fragilityCallers}`,
    ...page.notes,
    ...metadata.lines,
    ...sections,
    ...(page.summary ? [page.summary] : []),
    ...(page.tail ? [page.tail] : []),
  ].join("\n");
}
