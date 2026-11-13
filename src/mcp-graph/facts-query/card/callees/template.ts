/** Шаблон callees сохраняет порядок вызовов, новых определений и исходников. */
import { metadataFields } from "../shared/layout.ts";
import { repoSectionLines, type RepoSection } from "../shared/repo.ts";
import type { CardTemplate } from "../shared/template.ts";

export type CalleesHeading = {
  declaration: {
    name: string;
    location: string;
    repo?: string;
    signature: string;
  };
  returnText?: string;
  callers?: { total: number; tests: number };
};

type CalleesInput = CalleesHeading & {
  total: number;
  summary: string;
  definitionsTotal: number;
  newDefinitions: number;
  calls: readonly RepoSection[];
  candidates: readonly RepoSection[];
  definitions: readonly RepoSection[];
  sources: readonly RepoSection[];
  repo?: string;
  tail?: string;
};

export const calleesPageProfiles = {
  initial: { context: "snippet" },
  continuation: { context: "args" },
} as const;

export const calleesTemplate: CardTemplate<CalleesInput> = {
  render(input) {
    const { declaration } = input;

    return [
      metadataFields(
        declaration.name,
        declaration.location,
        declaration.repo ? `repo ${declaration.repo}` : undefined,
        declaration.signature,
      ),
      input.returnText
        ? `return ${input.returnText.replace(/^:\s*/, "")}`
        : undefined,
      input.callers
        ? `callers=${input.callers.total} testCall=${input.callers.tests}`
        : undefined,
      `calls=${input.total}`,
      input.summary || undefined,
      input.definitionsTotal
        ? `definitions=${input.definitionsTotal} new=${input.newDefinitions} prior=${input.definitionsTotal - input.newDefinitions} (page targets)`
        : undefined,
      repoSectionLines(
        [
          ...input.calls,
          ...input.candidates,
          ...input.definitions,
          ...input.sources,
        ],
        true,
        input.repo,
      ),
      input.tail || undefined,
    ];
  },
};
