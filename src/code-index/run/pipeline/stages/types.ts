/** Контракты результатов трёх вычислительных стадий до публикации. */
import type { FactsMap } from "../../../fact-graph/model/types.ts";
import type { RepoIndex } from "../../../file-graph/repo/repo-index.ts";
import type { BlameCollect } from "../../../git/collect-blame.ts";

export type ParseStageResult = {
  index: RepoIndex;
  milliseconds: Map<string, number>;
};

export type GitStageResult = {
  collected: Map<string, BlameCollect>;
  milliseconds: Map<string, number>;
};

export type ResolveStageResult = {
  factsByRepo: Record<string, FactsMap>;
  /** Только контекст неизменённых файлов; публикация не заменяет им сохранённые использования. */
  contextDeclarations?: Record<string, FactsMap>;
  milliseconds: Map<string, number>;
  changedRoots: number;
  resolveFileCounts: Readonly<Record<string, number>>;
};

export type StageResults = {
  parsed: ParseStageResult;
  git: GitStageResult;
  resolved: ResolveStageResult;
};
