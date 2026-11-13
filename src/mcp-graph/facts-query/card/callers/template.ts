/** Варианты callers: объявление с потребителями и каталог объявлений файла. */
import type { FactsEnvelope } from "../../../types.ts";
import { metadataFields } from "../shared/layout.ts";
import { oneLine } from "../shared/lines.ts";
import { repoSectionLines, type RepoSection } from "../shared/repo.ts";
import type { CardTemplate } from "../shared/template.ts";

export type CallerHeading = {
  declaration: {
    name: string;
    location: string;
    repo?: string;
    signature: string;
    librarySource?: string;
    imported?: { source: string; name: string };
  };
  metric?: NonNullable<FactsEnvelope["metric"]>;
  total: number;
  files: number;
};

type CallerSymbolInput = CallerHeading & {
  summary: string;
  notes: readonly string[];
  metadataLines: readonly string[];
  usage: readonly RepoSection[];
  candidates: readonly RepoSection[];
  possible: readonly RepoSection[];
  sources: readonly RepoSection[];
  metadataSections: readonly RepoSection[];
  repo?: string;
  tail?: string;
};

export const callersSymbolTemplate: CardTemplate<CallerSymbolInput> = {
  render(input) {
    const { declaration } = input;

    return [
      metadataFields(
        declaration.name,
        declaration.location,
        declaration.repo ? `repo ${declaration.repo}` : undefined,
        declaration.signature,
      ),
      declaration.librarySource || undefined,
      declaration.imported
        ? `source ${oneLine(declaration.imported.source)} · ${declaration.imported.name}`
        : undefined,
      input.metric
        ? `fanIn=${input.metric.fanIn} fanOut=${input.metric.fanOut} testCall=${input.metric.testCall} fragilityCallers=${input.metric.fragilityCallers}`
        : undefined,
      `callers=${input.total} files=${input.files}`,
      input.summary || undefined,
      input.notes,
      input.metadataLines,
      repoSectionLines(
        [
          ...input.usage,
          ...input.candidates,
          ...input.possible,
          ...input.sources,
          ...input.metadataSections,
        ],
        true,
        input.repo,
      ),
      input.tail || undefined,
    ];
  },
};

type CallerFileInput = {
  file: string;
  repo?: string;
  total: number;
  summary: string;
  declarations: readonly string[];
  tail?: string;
};

export const callersFileTemplate: CardTemplate<CallerFileInput> = {
  render: (input) => [
    `${input.file}${input.repo ? ` repo ${input.repo}` : ""} decls=${input.total}`,
    input.summary || undefined,
    input.declarations,
    input.tail || undefined,
  ],
};
