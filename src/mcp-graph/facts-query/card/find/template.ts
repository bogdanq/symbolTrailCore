/** Варианты find: список точек и единственная точка без объявления. */
import { repoSectionLines, type RepoSection } from "../shared/repo.ts";
import type { CardTemplate } from "../shared/template.ts";

type FindListInput = {
  total: number;
  files: number;
  summary: string;
  notes: readonly string[];
  metadata: readonly RepoSection[];
  points: readonly RepoSection[];
  candidates: readonly RepoSection[];
  tail?: string;
};

export const findPointProfiles = {
  named: { keepNames: true },
  usages: { keepNames: false },
} as const;

export const findListTemplate: CardTemplate<FindListInput> = {
  render: (input) => [
    `points=${input.total} files=${input.files}`,
    input.summary || undefined,
    input.notes,
    repoSectionLines([...input.metadata, ...input.points, ...input.candidates]),
    input.tail || undefined,
  ],
};

type FindPointInput = {
  location: string;
  role: string;
  name: string;
  repo?: string;
};

export const findPointTemplate: CardTemplate<FindPointInput> = {
  render: (input) => [
    `${input.location} ${input.role} ${input.name}${input.repo ? ` repo ${input.repo}` : ""}`,
  ],
};
