/** Рекурсивный обход с общим фильтром каталогов и файлов индекса. */
import * as fs from "fs";
import * as path from "path";
import { keepIndexPath, skipIndexDir } from "./index-path.ts";
import { listGitFiles } from "../git/git-changes.ts";
import { mapPool } from "../run/jobs/pool.ts";
import { capturedSourceState } from "../run/input/captured-sources.ts";
import { missingPath } from "../ts-runtime/file-errors.ts";

export const INPUT_FILE_CONCURRENCY = 16;

export function getAllFiles(
  dirPath: string,
  extensions: string[],
  arrayOfFiles: string[] = [],
  environment?: NodeJS.ProcessEnv,
): string[] {
  const gitFiles = listGitFiles(
    dirPath,
    extensions,
    environment,
  );

  if (gitFiles) {
    for (const id of gitFiles) {
      const filePath = path.resolve(dirPath, id);
      const captured = capturedSourceState(filePath);

      if (captured.known) {
        if (captured.source) arrayOfFiles.push(filePath);

        continue;
      }

      try {
        if (fs.statSync(filePath).isFile()) arrayOfFiles.push(filePath);
      }

      catch (error: unknown) {
        if (!missingPath(error)) throw error;
      }
    }

    return arrayOfFiles;
  }

  function walk(dir: string): void {
    const files = fs.readdirSync(dir, { withFileTypes: true });

    for (const entry of files) {
      const filePath = path.join(dir, entry.name);

      const stat =
        entry.isFile() || entry.isDirectory() ? entry : fs.statSync(filePath);

      if (stat.isDirectory()) {
        if (!skipIndexDir(entry.name)) walk(filePath);
      }

      else {
        const rel = path.relative(dirPath, filePath);

        if (keepIndexPath(rel, extensions)) arrayOfFiles.push(filePath);
      }
    }
  }

  walk(dirPath);

  return arrayOfFiles;
}

/** Проверка входов не сериализует задержки stat каждого исходника. */
export async function getAllFilesAsync(
  dirPath: string,
  extensions: string[],
  environment?: NodeJS.ProcessEnv,
): Promise<string[]> {
  const gitFiles = listGitFiles(
    dirPath,
    extensions,
    environment,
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

      if (entry.isDirectory() || directoryByName.get(entry.name)) {
        if (!skipIndexDir(entry.name)) await walk(file);
      }

      else if (keepIndexPath(path.relative(dirPath, file), extensions)) {
        files.push(file);
      }
    }
  }

  await walk(dirPath);

  return files;
}
