/** review печатает сырой diff перед сгруппированным внешним контекстом. */
import { repoSectionLines, type RepoSection } from "../shared/repo.ts";
import { cardLines, type CardTemplate } from "../shared/template.ts";

type ReviewInput = {
  raw: readonly string[];
  markers: readonly RepoSection[];
  bindings: readonly RepoSection[];
  sources: readonly RepoSection[];
  omissions: readonly string[];
};

export const reviewTemplate: CardTemplate<ReviewInput> = {
  render: (input) => {
    const context = repoSectionLines(
      [...input.markers, ...input.bindings, ...input.sources],
      true,
    );

    return [
      input.raw,
      context.length ? cardLines("", context) : undefined,
      input.omissions,
    ];
  },
};
