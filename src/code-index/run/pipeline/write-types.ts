import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { GitIssueMaps } from "../../git/build-git.ts";
import type { Node } from "../../file-graph/types.ts";
import type { RootInput } from "../../file-graph/repo/repo-index.ts";
import type {
  RepoWritePlan,
  RepoSourceSnapshot,
} from "../../../sqlite/store.ts";
import type { PreparedRoot } from "./persist-types.ts";
import type { ParsedFile } from "../parse/parse-pool.ts";
import type { StagedRoot } from "./publication-stage.ts";
import type { FileGraphContext } from "../../file-graph/context.ts";

/** Вычисления завершены до записи; самостоятельный persistRoot сохраняет свой публичный вход. */
export type WriteItem = {
  context?: FileGraphContext;
  source?: RepoSourceSnapshot;
  prepared?: PreparedRoot;
  staged?: StagedRoot;
  name: string;
  path: string;
  pkg?: string;
  configuration?: Record<string, string | null>;
  root: RootInput;
  fileMap: Record<string, Node>;
  factsMap: FactsMap;
  syntax?: Record<string, ParsedFile>;
  quiet: boolean;
  plan?: RepoWritePlan | null;
  git?: GitIssueMaps;
  onBlame?: (done: number, total: number) => void;
  onBlameSpan?: (ms: number) => void;
};

export type VectorRepo = {
  name: string;
  fileMap: Record<string, Node>;
  factsMap: FactsMap;
};

export type LoopState = {
  files: number;
  facts: number;
  edges: number;
  sqliteMs: number;
  writtenN: number;
  vectorRepos: VectorRepo[];
};
