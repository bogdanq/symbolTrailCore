/** Контекст мира передаётся один раз; каждое IPC-задание принадлежит одному файлу. */
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { ImportOrigin } from "../../fact-graph/imports/types.ts";
import type { Fact, FactsMap, LibCard } from "../../fact-graph/model/types.ts";
import type { BindingScopes } from "../../lang/javascript/binding-scopes.ts";

import type { WriteSites } from "../../fact-graph/semantic/write-sites.ts";
import type { SharedFiles } from "../../ts-runtime/shared-files.ts";
import type { SessionStatistics } from "../../fact-graph/semantic/persistent-session.ts";

export type SemanticUsage = {
  threadId?: number;
  heapBytes: number;
  heapTotalBytes?: number;
  externalBytes: number;
  dependencyReads?: number;
  liveProgramCount?: number;
  sourceFileCount?: number;
  sourceBytes?: number;
  configuredRootCount?: number;
  root?: string;
  sessions: SessionStatistics;
};

export type SemanticProject = {
  cwd: string;
  configFile?: string;
  files: string[];
  roots: string[];
  visibleFiles?: string[];
};

export type SemanticReadContext = {
  declarations: Record<string, FactsMap>;
  writeSites: WriteSites;
};

export type SemanticContext = {
  snapshots: RootSnapshot[];
  declarations: Record<string, FactsMap>;
  writeSites?: WriteSites;
  sharedFiles?: SharedFiles;
  projects?: Record<string, SemanticProject>;
  dependencies?: Record<string, string[]>;
};

export type SemanticJob = {
  seq: number;
  name: string;
  fileId: string;
  owner?: string;
  facts: Fact[];
  imports: Map<string, ImportOrigin>;
  libs: LibCard[];
  scopes?: BindingScopes;
  /** Перенумерация библиотек выполняется уже в изолированной копии исполнителя. */
  libRemap?: LibraryRemapping[];
  resultPatch?: true;
};

/** null сохраняет неподтверждённую ссылку, удаляя устаревший индекс реестра. */
export type LibraryRemapping = [
  fact: number,
  library: number | null,
  reference?: number,
];

export type SemanticFactField =
  | "origin"
  | "binding"
  | "originResolution"
  | "lib"
  | "likely"
  | "overrides"
  | "targetCandidates";

export type SemanticFactState = Pick<Fact, SemanticFactField>;

export type SemanticFactChange = {
  index: number;
  set?: Partial<SemanticFactState>;
  unset?: SemanticFactField[];
};

export type SemanticFactsPatch = {
  count: number;
  changes: SemanticFactChange[];
  libraries: number[];
};

export type SemanticResult = {
  seq: number;
  libs: LibCard[];
  elapsedMs: number;
} & (
  | { facts: Fact[]; patch?: never }
  | { patch: SemanticFactsPatch; facts?: never }
);

export type SemanticRequest =
  | {
      type: "init";
      context: SemanticContext;
      generation?: number;
      warm?: boolean;
      retainSession?: boolean;
      compatibility?: string;
    }
  | { type: "job"; job: SemanticJob; generation?: number }
  | { type: "release"; generation: number }
  | { type: "close" };

export type SemanticResponse = (
  | { type: "ready"; initMs?: number; factPatches?: true }
  | { type: "types"; name: string }
  | { type: "context"; name: string; phase: "open" | "close" }
  | { type: "native-session"; name: string; milliseconds: number }
  | { type: "done"; result: SemanticResult }
  | { type: "error"; message: string }
  | { type: "closed" }
  | { type: "released" }
) & { generation?: number; usage?: SemanticUsage };
