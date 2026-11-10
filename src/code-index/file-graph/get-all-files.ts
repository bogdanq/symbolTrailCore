/** Рекурсивный обход с общим фильтром каталогов и файлов индекса. */
import * as fs from "fs";
import * as path from "path";
import { keepIndexPath, skipIndexDir } from "./index-path.ts";
import { listGitFiles } from "../git/git-changes.ts";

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

      try {
        if (fs.statSync(filePath).isFile()) arrayOfFiles.push(filePath);
      }

      catch (error: unknown) {
        if (
          error instanceof Error &&
          "code" in error &&
          (error.code === "ENOENT" || error.code === "ENOTDIR")
        ) {
          continue;
        }

        throw error;
      }
    }

    return arrayOfFiles;
  }

  function walk(dir: string): void {
    const files = fs.readdirSync(dir);

    for (const file of files) {
      const filePath = path.join(dir, file);
      const stat = fs.statSync(filePath);

      if (stat.isDirectory()) {
        if (!skipIndexDir(file)) walk(filePath);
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
