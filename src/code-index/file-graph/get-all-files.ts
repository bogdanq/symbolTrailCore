/** Рекурсивный обход с общим фильтром каталогов и файлов индекса. */
import * as fs from "fs";
import * as path from "path";
import {
  keepIndexPath,
  skipIndexDir,
  type IndexExclusions,
} from "./index-path.ts";
import { listGitFiles } from "../git/git-changes.ts";
import { mapPool } from "../run/jobs/pool.ts";
import { capturedSourceState } from "../run/input/captured-sources.ts";
import { missingPath } from "../ts-runtime/file-errors.ts";

export const INPUT_FILE_CONCURRENCY = 16;

type FileListOptions = {
  environment?: NodeJS.ProcessEnv;
  exclusions?: IndexExclusions;
};

function listIndexGitFiles(
  root: string,
  extensions: readonly string[],
  { environment, exclusions }: FileListOptions,
): string[] | null {
  const files = listGitFiles(
    root,
    extensions,
    environment,
  );

  if (!files || !exclusions) return files;

  return files.filter((id) => !exclusions.matchesFile(id));
}

function keepDiskEntry(
  relative: string,
  directory: boolean,
  extensions: readonly string[],
  exclusions?: IndexExclusions,
): boolean {
  if (directory)
    return (
      !skipIndexDir(path.basename(relative)) &&
      !exclusions?.matchesDirectory(relative)
    );

  return (
    !exclusions?.matchesFile(relative) && keepIndexPath(relative, extensions)
  );
}

export function getAllFiles(
  dirPath: string,
  extensions: readonly string[],
  options: FileListOptions = {},
): string[] {
  const files: string[] = [];

  const gitFiles = listIndexGitFiles(
    dirPath,
    extensions,
    options,
  );

  if (gitFiles) {
    for (const id of gitFiles) {
      const filePath = path.resolve(dirPath, id);
      const captured = capturedSourceState(filePath);

      if (captured.known) {
        if (captured.source) files.push(filePath);

        continue;
      }

      try {
        if (fs.statSync(filePath).isFile()) files.push(filePath);
      }

      catch (error: unknown) {
        if (!missingPath(error)) throw error;
      }
    }

    return files;
  }

  function walk(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    for (const entry of entries) {
      const file = path.join(dir, entry.name);

      const stat =
        entry.isFile() || entry.isDirectory() ? entry : fs.statSync(file);

      const directory = stat.isDirectory();

      if (
        !keepDiskEntry(
          path.relative(dirPath, file),
          directory,
          extensions,
          options.exclusions,
        )
      )
        continue;

      if (directory) walk(file);

      else files.push(file);
    }
  }

  walk(dirPath);

  return files;
}

/** Проверка входов не сериализует задержки stat каждого исходника. */
export async function getAllFilesAsync(
  dirPath: string,
  extensions: readonly string[],
  options: FileListOptions = {},
): Promise<string[]> {
  const gitFiles = listIndexGitFiles(
    dirPath,
    extensions,
    options,
  );

  if (gitFiles) {
    const files = await mapPool(
      gitFiles,
      INPUT_FILE_CONCURRENCY,
      async (id) => {
        const file = path.resolve(dirPath, id);

        try {
          return (await fs.promises.stat(file)).isFile() ? file : undefined;
        }

        catch (error: unknown) {
          if (missingPath(error)) return undefined;

          throw error;
        }
      },
    );

    return files.filter((file): file is string => file !== undefined);
  }

  const files: string[] = [];

  async function walk(directory: string): Promise<void> {
    const entries = await fs.promises.readdir(directory, {
      withFileTypes: true,
    });

    const otherEntries = entries.filter(
      (entry) => !entry.isFile() && !entry.isDirectory(),
    );

    const otherTypes = await mapPool(
      otherEntries,
      INPUT_FILE_CONCURRENCY,
      async ({ name }) => {
        const stat = await fs.promises.stat(path.join(directory, name));

        return [name, stat.isDirectory()] as const;
      },
    );

    const directoryByName = new Map(otherTypes);

    for (const entry of entries) {
      const file = path.join(directory, entry.name);

      const nested =
        entry.isDirectory() || directoryByName.get(entry.name) === true;

      if (
        !keepDiskEntry(
          path.relative(dirPath, file),
          nested,
          extensions,
          options.exclusions,
        )
      )
        continue;

      if (nested) await walk(file);

      else files.push(file);
    }
  }

  await walk(dirPath);

  return files;
}
