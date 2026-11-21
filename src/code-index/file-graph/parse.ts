import {
  parseFileSync,
  type ParsedFile,
  type ParseInput,
  type ParseSource,
} from "../lang/parsed-file.ts";

/** Синхронный разбор без владения пулом; источник байтов задаёт вызывающий слой. */
export function parseFilesSync(
  files: readonly ParseInput[],
  onTick?: (done: number, total: number) => void,
  readSource?: (absPath: string) => ParseSource | undefined,
): Map<string, ParsedFile> {
  const out = new Map<string, ParsedFile>();
  let done = 0;

  for (const file of files) {
    out.set(
      file.id,
      parseFileSync(
        file.absPath,
        file.id,
        readSource?.(file.absPath),
      ),
    );

    done += 1;
    onTick?.(done, files.length);
  }

  return out;
}

export type RepoParseInput = { repo: string; fileId: string; absPath: string };

export type ParseRepos = (
  files: readonly RepoParseInput[],
  onTick?: (done: number, total: number) => void,
  onParseSpan?: (repo: string, ms: number) => void,
  readSource?: (absPath: string) => ParseSource | undefined,
) => Promise<Record<string, Map<string, ParsedFile>>>;

/** Библиотечный async-вход не создаёт воркеры без явно переданного исполнителя. */
export const parseRepos: ParseRepos = async (
  files,
  onTick,
  onParseSpan,
  readSource,
) => {
  const parsed: Record<string, Map<string, ParsedFile>> = {};
  const started = performance.now();
  let done = 0;

  for (const file of files) {
    const rows = (parsed[file.repo] ??= new Map());

    rows.set(
      file.fileId,
      parseFileSync(
        file.absPath,
        file.fileId,
        readSource?.(file.absPath),
      ),
    );

    done += 1;
    onTick?.(done, files.length);
  }

  for (const repo of Object.keys(parsed))
    onParseSpan?.(repo, performance.now() - started);

  return parsed;
};
