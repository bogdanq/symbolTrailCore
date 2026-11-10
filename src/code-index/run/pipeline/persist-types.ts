import type { FactsMap } from "../../fact-graph/model/types.ts";
import type {
  BuildChunkMapArgs,
  buildChunkMap,
} from "../../chunk/build-chunks.ts";
import type { GitIssueMaps, BlameCollect } from "../../git/build-git.ts";
import type { PreparsedFile } from "../../fact-graph/builder/build.ts";
import type {
  RepoWritePlan,
  RepoSourceSnapshot,
  EncodedParsedFile,
} from "../../../sqlite/store.ts";
import type { ParsedFile } from "../parse/parse-pool.ts";

export type PersistRootResult = {
  plan: RepoWritePlan | null;
  factsMap: FactsMap;
};

export type PersistOptions = {
  source?: RepoSourceSnapshot;
  prepared?: PreparedRoot;
  readSource?: BuildChunkMapArgs["readSource"];
  /** Входы, использованные при разрешении графа до передачи на запись. */
  configuration?: Record<string, string | null>;
  /** Изменение входных данных сделало снимок неактуальным: прежние хеши не используем. */
  rebuild?: boolean;
  preparsed?: Map<string, PreparsedFile>;
  onTypes?: (phase: "start" | "end") => void;
  git?: GitIssueMaps;
  onBlame?: (done: number, total: number) => void;
  onWrite?: (phase: "start" | "end") => void;
  /** Blame, уже запущенный параллельно с парсингом. */
  blameEarly?: Promise<BlameCollect>;
  onBlameSpan?: (ms: number) => void;
  /** План снимка. Есть — `scanContentChange` по карте не вызывается. */
  plan?: RepoWritePlan | null;
  /** Список путей пуст и blame живой. Пишется только `head_sha`. */
  quiet?: boolean;
  syntax?: Record<string, ParsedFile>;
  /** После подготовки payload координатор снимает ссылки на сырые факты завершённой фазы. */
  releaseSyntax?: () => void;
};

export type PipelineResult = {
  source?: RepoSourceSnapshot;
  configuration: Record<string, string | null>;
  factsMap: FactsMap;
  gitMap: GitIssueMaps["gitMap"];
  issueMap: GitIssueMaps["issueMap"];
  chunkMap: Awaited<ReturnType<typeof buildChunkMap>>;
  encodedSyntax?: Record<string, EncodedParsedFile>;
};

export type PreparedRoot = {
  plan: RepoWritePlan | null;
  built: PipelineResult;
};
