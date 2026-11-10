/** Общий порядок вывода каталога кандидатов и живости объявления. */
import type { CardTemplate } from "../shared/template.ts";
import { repoSectionLines, type RepoSection } from "../shared/repo.ts";

type DeadTemplateInput = {
  header: string[];
  selection: string;
  rows: string[];
  possible: readonly RepoSection[];
  continuation?: string;
};

export const deadTemplate: CardTemplate<DeadTemplateInput> = {
  render: (input) => [
    input.header,
    input.selection,
    input.rows,
    repoSectionLines(input.possible),
    input.continuation || undefined,
  ],
};
