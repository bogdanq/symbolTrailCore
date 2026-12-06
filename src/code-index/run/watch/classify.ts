import * as path from "node:path";
import { keepIndexPath, skipIndexDir } from "../../file-graph/index-path.ts";
import { assembleJavascriptPack } from "../../lang/javascript/pack.ts";
import {
  isInside,
  isResolutionConfigName,
  readFileStat,
  watchPathExcluded,
  type WatchRoot,
} from "./paths.ts";

const EXTENSIONS = assembleJavascriptPack(() => []).extensions;

export type WatchKind = "source" | "resolution" | "catalog" | "unknown";

type WatchNotice = {
  file: string;
  kind: WatchKind;
};

type WatchScope = {
  catalog: string;
  roots: readonly WatchRoot[];
  configs: ReadonlySet<string>;
};

/** Одно событие даёт одно уведомление, если путь может повлиять на индекс. */
export function classifyWatchEvent(
  directory: string,
  filename: string | null,
  scope: WatchScope,
): WatchNotice[] {
  if (filename === null) return [{ file: directory, kind: "unknown" }];

  const file = path.resolve(directory, filename);

  if (isInside(file, scope.catalog)) return [{ file, kind: "catalog" }];

  if (coversConfig(file, scope.configs)) return [{ file, kind: "resolution" }];

  const kind = isResolutionConfigName(file) ? "resolution" : "source";
  let insideRoot = false;
  let info: ReturnType<typeof readFileStat> | null;

  const stat = () => {
    if (info === undefined) info = readFileStat(file) ?? null;

    return info;
  };

  for (const { path: root, exclusions } of scope.roots) {
    if (isInside(file, root)) return [{ file, kind }];

    if (!isInside(root, file)) continue;

    insideRoot = true;
    const relative = path.relative(root, file);

    if (
      watchPathExcluded(
        relative,
        exclusions,
        stat,
      )
    )
      continue;

    if (kind === "resolution" || keepIndexPath(relative, EXTENSIONS))
      return [{ file, kind }];

    if (skipIndexDir(path.basename(relative))) continue;

    const entry = stat();

    // Удалённый каталог недоступен для stat; перепроверяем без угадывания пары переименования.
    if (!entry || entry.isDirectory()) return [{ file, kind }];
  }

  return kind === "resolution" && !insideRoot ? [{ file, kind }] : [];
}

function coversConfig(file: string, configs: ReadonlySet<string>): boolean {
  for (const config of configs) {
    if (isInside(file, config)) return true;
  }

  return false;
}
