/** Варианты callers: объявление с потребителями и каталог объявлений файла. */
import type { FactsEnvelope } from "../../../types.ts";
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
      `${declaration.name}  ${declaration.location}${declaration.repo ? ` repo ${declaration.repo}` : ""}  ${declaration.signature}`,
      declaration.librarySource || undefined,
      declaration.imported
        ? `source ${oneLine(declaration.imported.source)} · ${declaration.imported.name}`
        : undefined,
      input.metric
        ? `fanIn ${input.metric.fanIn} · fanOut ${input.metric.fanOut} · testCall ${input.metric.testCall} · fragilityCallers ${input.metric.fragilityCallers}`
        : undefined,
      `callers ${input.total} · ${input.files} files`,
      input.summary,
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
        false,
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
    `${input.file}${input.repo ? ` repo ${input.repo}` : ""}  ${input.total} decls`,
    input.summary,
    input.declarations,
    input.tail || undefined,
  ],
};
