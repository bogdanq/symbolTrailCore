/** Адаптер запуска использует захваченные командой байты. */
import { capturedSource } from "../input/captured-sources.ts";
import {
  parseFileSync as parseSourceFile,
  type ParseSource,
} from "../../lang/parsed-file.ts";

export {
  emptyParsed,
  type ParseInput,
  type ParsedFile,
  type ParseSource,
} from "../../lang/parsed-file.ts";

export function parseFileSync(
  absPath: string,
  fileId: string,
  source: ParseSource | undefined = capturedSource(absPath),
) {
  return parseSourceFile(
    absPath,
    fileId,
    source,
  );
}
