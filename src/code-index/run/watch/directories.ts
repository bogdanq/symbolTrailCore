import * as fs from "node:fs";
import * as path from "node:path";
import { skipIndexDir } from "../../file-graph/index-path.ts";
import {
  isInside,
  isResolutionConfigName,
  readFileStat,
  watchPathExcluded,
  type WatchRoot,
} from "./paths.ts";

const CONFIG_ANCESTORS = 8;

type WatchDirectory = {
  key: string;
  ignored: (file: string) => boolean;
};

/** План подписок: исходные деревья и неглубокое наблюдение за метаданными. */
export function collectWatchDirectories(
  roots: readonly WatchRoot[],
  configs: ReadonlySet<string>,
  catalog: string,
): Map<string, WatchDirectory> {
  const directories = new Map<string, boolean>();

  for (const { path: root } of roots) {
    addDirectory(
      directories,
      root,
      true,
    );

    let directory = path.dirname(root);

    for (let hop = 0; hop < CONFIG_ANCESTORS; hop += 1) {
      addDirectory(
        directories,
        directory,
        false,
      );

      const parent = path.dirname(directory);

      if (parent === directory) break;

      directory = parent;
    }
  }

  for (const file of configs) {
    addDirectory(
      directories,
      path.dirname(file),
      false,
    );
  }

  addDirectory(
    directories,
    path.dirname(catalog),
    false,
  );

  const locations = [...directories].map(([directory, nested]) => ({
    directory,
    nested,
    physical: fs.realpathSync(directory),
  }));

  const recursive = locations.filter((location) => location.nested);

  const metadata = [...configs, catalog];

  const targets = [
    ...new Set([...roots.map((root) => root.path), ...metadata]),
  ];

  const selected = new Map<string, WatchDirectory>();

  for (const { directory, nested, physical } of locations) {
    if (
      nested &&
      recursive.some(
        (parent) =>
          parent.directory !== directory &&
          isInside(parent.directory, directory) &&
          physical ===
            path.resolve(
              parent.physical,
              path.relative(parent.directory, directory),
            ),
      )
    ) {
      continue;
    }

    const sourceRoots = nested
      ? roots
          .filter((root) => isInside(directory, root.path))
          .sort((left, right) => left.path.localeCompare(right.path))
      : [];

    const files = (nested ? metadata : targets)
      .filter((file) => isInside(directory, file))
      .sort();

    selected.set(directory, {
      key: JSON.stringify([
        physical,
        nested,
        sourceRoots.map((root) => [root.path, root.exclusions?.paths]),
        files,
      ]),
      ignored: nested
        ? (file) =>
            ignoreSource(
              file,
              sourceRoots,
              files,
            )
        : (file) =>
            ignoreMetadata(
              file,
              directory,
              files,
            ),
    });
  }

  return selected;
}

/** Явно выбранный вложенный корень разрешён даже внутри исключённого дерева. */
function ignoreSource(
  file: string,
  roots: readonly WatchRoot[],
  metadata: readonly string[],
): boolean {
  if (metadata.some((target) => isInside(file, target))) return false;

  for (const { path: root, exclusions } of roots) {
    if (isInside(file, root)) return false;

    if (!isInside(root, file)) continue;

    if (
      watchPathExcluded(
        path.relative(root, file),
        exclusions,
        () => readFileStat(file),
      )
    )
      continue;

    // Скрытые исходные файлы допустимы; исключаем именно каталоги.
    if (skipIndexDir(path.basename(file)) && readFileStat(file)?.isDirectory())
      continue;

    return false;
  }

  return true;
}

/** Предки нужны для новых конфигов и восстановления отсутствующих корней. */
function ignoreMetadata(
  file: string,
  directory: string,
  targets: readonly string[],
): boolean {
  if (file === directory) return false;

  if (path.dirname(file) !== directory) return true;

  return (
    !isResolutionConfigName(file) &&
    !targets.some((target) => isInside(file, target))
  );
}

function addDirectory(
  directories: Map<string, boolean>,
  directory: string,
  recursive: boolean,
): void {
  let existing = directory;

  while (!readFileStat(existing)?.isDirectory()) {
    const parent = path.dirname(existing);

    if (parent === existing) {
      throw new Error(`watch: no accessible ancestor of ${directory}`);
    }

    existing = parent;
  }

  const alreadyRecursive = directories.get(existing) === true;

  directories.set(
    existing,
    alreadyRecursive || (recursive && existing === directory),
  );
}
