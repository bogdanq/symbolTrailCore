import * as path from "node:path";
import ts from "typescript";

export function fileKey(file: string): string {
  const absolute = path.resolve(file);

  return ts.sys.useCaseSensitiveFileNames ? absolute : absolute.toLowerCase();
}

/** Кэш принадлежит одному проходу; относительные пути учитывают смену cwd. */
export function createFileKeyCache(): (file: string) => string {
  const absolute = new Map<string, string>();
  const relative = new Map<string, string>();
  let cwd: string | undefined;
  let caseSensitive = ts.sys.useCaseSensitiveFileNames;

  return (file) => {
    if (caseSensitive !== ts.sys.useCaseSensitiveFileNames) {
      absolute.clear();
      relative.clear();
      caseSensitive = ts.sys.useCaseSensitiveFileNames;
    }

    const isAbsolute =
      path.isAbsolute(file) &&
      (process.platform !== "win32" || path.parse(file).root.length > 1);

    if (!isAbsolute) {
      const current = process.cwd();

      if (current !== cwd) {
        relative.clear();
        cwd = current;
      }
    }

    const cache = isAbsolute ? absolute : relative;
    const previous = cache.get(file);

    if (previous !== undefined) return previous;

    const key = fileKey(file);
    cache.set(file, key);

    return key;
  };
}
