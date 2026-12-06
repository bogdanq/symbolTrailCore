/** Общий тип снимка и помощники, которые делят все три стратегии: full, delta, quiet. */
import type { FactsMap, LibCard } from "../../fact-graph/model/types.ts";
import type { PreparsedFile } from "../../fact-graph/builder/build.ts";
import type { GitIssueMaps } from "../../git/build-git.ts";
import type { IssueTemplate } from "../../git/git-types.ts";
import type { Node, RawImport } from "../../file-graph/types.ts";
import type { ExportDraft } from "../../lang/index.ts";
import type { ParsedFile } from "../parse/parse-pool.ts";
import type { PhaseDurations } from "../storage/index-progress.ts";
import type { RepoWritePlan } from "../../../sqlite/store.ts";
import type { FileGraphContext } from "../../file-graph/context.ts";

export type SnapshotWork = {
  context?: FileGraphContext;
  name: string;
  path: string;
  alias?: string;
  sourceRoot?: string;
  exposes?: Record<string, string>;
  federationName?: string;
  pkg?: string;
  /** Входы разрешения до построения графа; запись не подменяет их текущими. */
  configuration?: Record<string, string | null>;
  fileMap: Record<string, Node>;
  factsMap: FactsMap;
  /** Реестр fact.lib.i передаётся явно: WeakMap не переживает IPC. */
  libs?: LibCard[];
  /** Сырой разбор, включая кэш неизменённых файлов; передаётся через IPC. */
  syntax?: Record<string, ParsedFile>;
  imports: Record<string, RawImport[]>;
  drafts: Record<string, ExportDraft>;
  git: GitIssueMaps;
  phases: PhaseDurations;
  /** Нет prev — null, запись делает полный REPLACE. Иначе план этого прогона, второй scan не нужен. */
  plan: RepoWritePlan | null;
  /** Список путей пуст и blame живой: факты не читались, запись — только head_sha. */
  quiet: boolean;
};

/** Вход любой стратегии снимка. Нет файла базы — полный прогон. */
export type SnapshotInput = {
  path: string;
  name: string;
  exclude?: readonly string[];
  alias?: string;
  sourceRoot?: string;
  exposes?: Record<string, string>;
  federationName?: string;
  /** Есть снимок — парсинг по content_hash, resolve по конусу, blame по истории Git. */
  dbPath?: string;
  /** Семантическое разрешение выполнит родитель после сборки всех снимков. */
  deferTypes?: boolean;
  /** При полной сборке родитель восстановит факты из syntax; дочернему Git нужны только объявления. */
  deferFacts?: boolean;
  issue?: IssueTemplate;
  onParse?: (done: number, total: number) => void;
  onBlame?: (done: number, total: number) => void;
  onTypes?: (phase: "start" | "end") => void;
};

export function preparsedOf(
  parsed: Map<string, ParsedFile>,
): Map<string, PreparsedFile> {
  const out = new Map<string, PreparsedFile>();

  for (const [id, row] of parsed) {
    out.set(id, {
      facts: row.facts,
      bindings: row.draft.bindings,
      imports: row.imports,
      scopes: row.scopes,
    });
  }

  return out;
}

export function filesOf(
  fileMap: Record<string, Node>,
  ids: readonly string[],
): { id: string; absPath: string }[] {
  return ids.flatMap((id) => {
    const file = fileMap[id];

    return file ? [{ id, absPath: file.absPath }] : [];
  });
}
