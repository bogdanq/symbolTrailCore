import * as path from "node:path";
import { keepIndexPath, skipIndexDir } from "../../file-graph/index-path.ts";
import { assembleJavascriptPack } from "../../lang/javascript/pack.ts";
import { isInside, isResolutionConfigName, readFileStat } from "./paths.ts";

const EXTENSIONS = assembleJavascriptPack(() => []).extensions;

export type WatchKind = "source" | "resolution" | "catalog" | "unknown";

type WatchNotice = {
  file: string;
  kind: WatchKind;
};

type WatchScope = {
  catalog: string;
  roots: readonly string[];
  configs: ReadonlySet<string>;
};

type RootRelation = {
  ancestor: boolean;
  relative?: string;
};

/** Одно событие наблюдения → нуль или больше уведомлений. Пустой список — путь вне индекса. */
export function classifyWatchEvent(
  directory: string,
  filename: string | null,
  scope: WatchScope,
): WatchNotice[] {
  if (filename === null) return [{ file: directory, kind: "unknown" }];

  const file = path.resolve(directory, filename);

  if (isInside(file, scope.catalog)) return [{ file, kind: "catalog" }];

  const related = relateRoots(scope.roots, file);

  if (coversConfig(file, scope.configs)) return [{ file, kind: "resolution" }];

  if (excluded(related)) return [];

  if (isResolutionConfigName(file)) {
    return [{ file, kind: "resolution" }];
  }

  return sourceNotices(file, related);
}

function relateRoots(roots: readonly string[], file: string): RootRelation[] {
  const related: RootRelation[] = [];

  for (const root of roots) {
    const ancestor = isInside(file, root);
    const inside = isInside(root, file);

    if (!ancestor && !inside) continue;

    const relation: RootRelation = { ancestor };

    if (inside) relation.relative = path.relative(root, file);

    related.push(relation);
  }

  return related;
}

function excluded(related: readonly RootRelation[]): boolean {
  let inside = 0;

  for (const relation of related) {
    if (relation.relative === undefined) continue;

    inside += 1;

    if (!parentSkipped(relation.relative)) return false;
  }

  return inside > 0;
}

function coversConfig(file: string, configs: ReadonlySet<string>): boolean {
  for (const config of configs) {
    if (isInside(file, config)) return true;
  }

  return false;
}

function sourceNotices(
  file: string,
  related: readonly RootRelation[],
): WatchNotice[] {
  const notices: WatchNotice[] = [];
  let info: ReturnType<typeof readFileStat> = undefined;
  let stated = false;

  for (const relation of related) {
    if (relation.ancestor) {
      notices.push({ file, kind: "source" });

      return notices;
    }

    if (relation.relative === undefined) continue;

    if (keepIndexPath(relation.relative, EXTENSIONS)) {
      notices.push({ file, kind: "source" });

      return notices;
    }

    if (segmentSkipped(relation.relative)) continue;

    if (!stated) {
      info = readFileStat(file);
      stated = true;
    }

    // Удалённый каталог недоступен для stat; перепроверяем без угадывания пары переименования.
    if (info?.isDirectory() || !info) notices.push({ file, kind: "source" });
  }

  return notices;
}

function parentSkipped(relative: string): boolean {
  return relative
    .split(path.sep)
    .slice(0, -1)
    .some((part) => skipIndexDir(part));
}

function segmentSkipped(relative: string): boolean {
  return relative.split(path.sep).some((part) => skipIndexDir(part));
}
