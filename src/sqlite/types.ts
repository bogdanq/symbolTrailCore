/** Публичные типы снимка index.sqlite. Одна база на индекс: `.SymbolTrail/db/<root>/index.sqlite`. */
import type { Fact, FactsMap, LibCard } from "../code-index/fact-graph/index";
import type { IndexDb } from "./open";
import type { ChunkMap } from "../code-index/chunk/chunk-types.ts";
import type { GitMap, IssueMap } from "../code-index/git/git-types.ts";
import type { Node, RepoEdge } from "../code-index/file-graph/types";
import type { ParsedFile } from "../code-index/lang/index.ts";
import type { EncodedParsedFile } from "./parse-codec.ts";

export type RepoMaps = {
  /** Версии вычисленного снимка; writer не перечитывает их с диска. */
  source?: RepoSourceSnapshot;
  fileMap: Record<string, Node>;
  factsMap: FactsMap;
  gitMap: GitMap;
  issueMap: IssueMap;
  chunkMap: ChunkMap;
  libs?: LibCard[];
  syntax?: Record<string, ParsedFile>;
  encodedSyntax?: Record<string, EncodedParsedFile>;
};

export type RepoSourceSnapshot = {
  headSha: string | null;
  files: Record<
    string,
    {
      contentHash: string;
      size: number;
      mtimeNs: string;
    }
  >;
};

export type RepoWriteMeta = {
  root: string;
  at: string;
  pkg?: string;
  alias?: string;
  sourceRoot?: string;
  exposes?: Record<string, string>;
  federationName?: string;
  /** Снимок входов, использованный индексатором; отсутствие допускает прямую запись карт. */
  configuration?: Record<string, string | null>;
};

/**
 * Что переписать при инкрементальной записи.
 * Нет плана — полный REPLACE репо (DELETE + insert).
 * `files` — L1–L3/L6 этого id (file, facts, out-edges, exports, chunk).
 * `edges` — только исходящие рёбра (hash совпал, `to` сменился).
 * `exports` — только витрина barrel (текст тот же, цель сменила exports).
 * `blame` — только L4 этого id (файл в git diff vs prev HEAD, либо ненулевой sha в blame не предок HEAD).
 */
export type RepoWritePlan = {
  files: string[];
  /** Текст прежний, зависимость изменилась: обновить разрешение фактов, сохраняя их id и чанки. */
  resolve?: string[];
  edges: string[];
  exports: string[];
  blame: string[];
  /** hash совпал, пара size/mtime_ns нет — обновить только её */
  stamps?: string[];
};

/** Хеши и HEAD из базы — решение skip без полного wipe / без полного readRepo. */
export type StoredRepoState = {
  headSha: string | null;
  /** Нет пригодного кэша синтаксиса: один раз разобрать даже при прежних байтах. */
  parseMissing?: string[];
  configuration?: Record<string, string | null>;
  files: Record<
    string,
    {
      contentHash: string | null;
      absPath: string;
      size: number | null;
      mtimeNs: string | null;
    }
  >;
};

export type RepoSnapshot = {
  fileMap: Record<string, Node>;
  factsMap: FactsMap;
  gitMap: GitMap;
  issueMap: IssueMap;
  chunkMap: ChunkMap;
  meta: { root: string; at: string; headSha?: string | null };
  pkg?: string;
  libs?: LibCard[];
};

export type RepoListRow = {
  name: string;
  root: string;
  at: string;
  pkg?: string;
  out?: RepoEdge[];
};

/** Database scope shared by indexed readers, independent of MCP. */
export type SqlScope = { db: IndexDb; repo: string };

export type StoredDecl = { file: string; fact: Fact; repo?: string };

/** Адрес объявления внутри физического снимка, независимо от формата MCP. */
export type FactTarget = { repo: string; symbol: string };

export type FactRelation = "origin" | "binding" | "initializedBy" | "overrides";

export type RelatedFacts = {
  target: FactTarget;
  origin: StoredDecl[];
  binding: StoredDecl[];
  initializedBy: StoredDecl[];
  overrides: StoredDecl[];
};

export type FactFile = { repo: string; file: string };

export type DeclarationTarget = FactFile & { symbol: string };

export type StoredFactHit = {
  file: string;
  line: number;
  role: Fact["role"];
  name: string;
  symbol?: string;
  repo?: string;
};
