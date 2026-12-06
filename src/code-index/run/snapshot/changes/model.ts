import type {
  RepoWritePlan,
  StoredRepoState,
} from "../../../../sqlite/store.ts";
import type { GitPaths } from "../../../git/git-changes.ts";
import type { IndexExclusions } from "../../../file-graph/index-path.ts";
import type { RootInput } from "../../../file-graph/repo/model.ts";

export const INDEX_CHANGE_KIND = {
  walk: "walk",
  delta: "delta",
  quiet: "quiet",
} as const;

export type IndexWalk = {
  kind: typeof INDEX_CHANGE_KIND.walk;
  /** Старый коммит недоступен: разобрать каждый файл обхода, хеш не решает. */
  parseAll?: boolean;
};

export type IndexDelta = {
  kind: typeof INDEX_CHANGE_KIND.delta;
  plan: RepoWritePlan;
  /** tree-sitter этих id. Остальные не читать. */
  parse: string[];
  fileIds: string[];
};

/** Список путей пуст и blame живой. Факты не читать. `fileIds` — id для resolve, без слоёв. */
type IndexQuiet = {
  kind: typeof INDEX_CHANGE_KIND.quiet;
  fileIds: string[];
};

export type IndexChange = IndexWalk | IndexDelta | IndexQuiet;

export type StoredBlame = readonly { file: string; sha: string }[] | undefined;

export type ListedPaths = Extract<GitPaths, { ok: true }>["list"];

export type ChangeSelection = {
  root: string;
  extensions: readonly string[];
  prev: StoredRepoState | undefined;
  storedBlame: StoredBlame;
  resolution?: Pick<
    RootInput,
    "alias" | "sourceRoot" | "exposes" | "federationName"
  >;
  collectBlame?: boolean;
  exclusions?: IndexExclusions;
};

export type FileProbe = {
  stamp: (id: string) => {
    size: number;
    mtimeNs: string;
    contentHash?: string;
  } | null;
  hash: (id: string) => string | null;
};

export type FileInventory = {
  touch: ReadonlySet<string>;
  gone: ReadonlySet<string>;
  alive: ReadonlySet<string>;
  parseMissing: ReadonlySet<string>;
};
