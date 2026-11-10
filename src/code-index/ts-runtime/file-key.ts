import * as path from "node:path";
import ts from "typescript";

export function fileKey(file: string): string {
  const absolute = path.resolve(file);

  return ts.sys.useCaseSensitiveFileNames ? absolute : absolute.toLowerCase();
}
