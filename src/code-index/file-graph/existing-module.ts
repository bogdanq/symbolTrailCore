/** Кандидат пути → существующий файл модуля (расширение / index). */
import * as fs from "fs";
import * as path from "path";

function existingFile(file: string): boolean {
  return fs.existsSync(file) && fs.statSync(file).isFile();
}

export function existingModule(
  base: string,
  extensions: string[],
  indexFiles: string[],
  fileExists: (file: string) => boolean = existingFile,
): string | null {
  const withExact = ["", ...extensions];

  for (const ext of withExact) {
    const fullPath = base + ext;

    if (fileExists(fullPath)) {
      return fullPath;
    }
  }

  for (const indexFile of indexFiles) {
    const fullPath = path.join(base, indexFile);

    if (fileExists(fullPath)) {
      return fullPath;
    }
  }

  return null;
}
