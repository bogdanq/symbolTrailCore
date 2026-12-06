/** Снимок репозитория и результат подготовки файлового индекса. */
import type { IssueTemplate } from "../../git/git-types.ts";
import type { IndexRoot, Node } from "../types.ts";
import type { ParsedFile } from "../../lang/parsed-file.ts";
import type { RepoWritePlan } from "../../../sqlite/store.ts";
import { foldRepoOut } from "./repo-edges.ts";
import type { FileGraphContext } from "../context.ts";
import type { ParseRepos } from "../parse.ts";
import type { ParseSource } from "../../lang/parsed-file.ts";

export type RootInput = {
  name?: string;
  path: string;
  /** Пути относительно корня. Завершающая косая черта обозначает каталог. */
  exclude?: readonly string[];
  alias?: string;
  /** Корень исходников для публичных импортов; file id остаётся относительным к path. */
  sourceRoot?: string;
  /** Явная карта публичных модулей; даже пустая отключает поиск Rspack. */
  exposes?: Record<string, string>;
  /** Имя Module Federation для сохранённой карты; имя снимка не меняется. */
  federationName?: string;
  issue?: IssueTemplate;
};

export type RootSnapshot = {
  context?: FileGraphContext;
  name: string;
  path: string;
  alias?: string;
  sourceRoot?: string;
  exposes?: Record<string, string>;
  federationName?: string;
  pkg?: string;
  configuration?: Record<string, string | null>;
  fileMap: Record<string, Node>;
};

export type RepoIndex = {
  meta: { root: string; at?: string; roots: IndexRoot[] };
  snapshots: RootSnapshot[];
  /** Один проход на файл, по имени снимка. */
  parsed: Record<string, Map<string, ParsedFile>>;
  /** null — у корня нет готового плана, запись считает его сама. */
  plans: Record<string, RepoWritePlan | null>;
  /** Список путей пуст и blame живой: факты не читать, запись — только head_sha. */
  quiet: Record<string, boolean>;
};

export function toIndexRoot(snap: RootSnapshot): IndexRoot {
  const out = foldRepoOut(snap);

  return {
    name: snap.name,
    path: snap.path,
    ...(snap.pkg ? { pkg: snap.pkg } : {}),
    ...(out ? { out } : {}),
  };
}

export type RepoIndexOptions = {
  /** Async-исполнитель владеет пулом и передаваемым ему снимком байтов. */
  parseFiles?: ParseRepos;
  readSource?: (absPath: string) => ParseSource | undefined;
  /** Повторный прогон: файл с тем же content_hash не парсится. */
  dbPath?: string;
  /** Прошедшее время разбора; в общем пуле — от старта очереди до готовности файлов корня. */
  onParseSpan?: (repo: string, ms: number) => void;
  /** Проверять покрытие и актуальность blame; самостоятельный API сохраняет прежний режим. */
  blame?: boolean;
};
