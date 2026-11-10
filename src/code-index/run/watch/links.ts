import * as fs from "node:fs";
import * as path from "node:path";
import { isInside, missingPath, readFileStat } from "./paths.ts";

/** Связывает физические цели файловых ссылок с путями выбранного корня. */
export function createWatchPaths(
  directory: string,
  plannedIgnored: (file: string) => boolean,
  onTargetsChanged: () => void,
) {
  const realDirectory = fs.realpathSync(directory);
  const links = new Map<string, string>();
  const targets = new Map<string, Set<string>>();

  function logicalPath(file: string): string {
    if (!isInside(realDirectory, file)) return file;

    return path.resolve(directory, path.relative(realDirectory, file));
  }

  function removeLink(file: string) {
    const previous = links.get(file);

    if (previous === undefined) return;

    links.delete(file);
    const aliases = targets.get(previous)!;
    aliases.delete(file);

    if (aliases.size === 0) {
      targets.delete(previous);
      onTargetsChanged();
    }
  }

  /** Цели каталогов не добавляем: Watchpack оставляет их ссылки неглубокими. */
  function updateLink(file: string): void {
    if (!readLinkStat(file)?.isSymbolicLink()) {
      removeLink(file);

      return;
    }

    if (readFileStat(file)?.isDirectory()) {
      removeLink(file);

      return;
    }

    const target = realTarget(file);

    if (target === links.get(file)) return;

    removeLink(file);

    if (target === undefined) return;

    links.set(file, target);
    const aliases = targets.get(target);

    if (aliases) aliases.add(file);

    else {
      targets.set(target, new Set([file]));
      onTargetsChanged();
    }
  }

  return {
    realDirectory,

    ignored(file: string): boolean {
      if (targets.has(file)) return false;

      const logical = logicalPath(file);

      if (!isInside(directory, logical) || plannedIgnored(logical)) {
        removeLink(logical);

        return true;
      }

      if (logical === directory) return false;

      updateLink(logical);

      return false;
    },

    eventPaths(file: string): string[] {
      const aliases = new Set(targets.get(file));

      for (const alias of aliases) updateLink(alias);

      const logical = logicalPath(file);

      if (isInside(directory, logical)) {
        const directoryExists =
          logical === directory || readLinkStat(logical)?.isDirectory();

        // При удалении дерева Watchpack может сообщить только его верхний путь.
        for (const alias of [...links.keys()]) {
          if (alias === logical || !isInside(logical, alias)) continue;

          if (directoryExists) updateLink(alias);

          else removeLink(alias);
        }

        if (logical !== directory) updateLink(logical);

        aliases.add(logical);
      }

      return [...aliases];
    },

    files(): string[] {
      return [...targets.keys()].sort();
    },
  };
}

function readLinkStat(file: string): fs.Stats | undefined {
  try {
    return fs.lstatSync(file);
  }

  catch (error: unknown) {
    if (missingPath(error)) return undefined;

    throw error;
  }
}

/** Отсутствующую цель сохраняем, чтобы наблюдать её повторное создание. */
function realTarget(file: string): string | undefined {
  try {
    return fs.realpathSync(file);
  }

  catch (error: unknown) {
    if (!missingPath(error)) throw error;
  }

  try {
    const target = path.resolve(path.dirname(file), fs.readlinkSync(file));
    let existing = path.dirname(target);

    while (true) {
      try {
        return path.resolve(
          fs.realpathSync(existing),
          path.relative(existing, target),
        );
      }

      catch (error: unknown) {
        if (!missingPath(error)) throw error;
      }

      const parent = path.dirname(existing);

      if (parent === existing) return target;

      existing = parent;
    }
  }

  catch (error: unknown) {
    if (missingPath(error)) return undefined;

    throw error;
  }
}
