/** Общая очередь файлов всех репозиториев и синхронный вход отдельного builder. */
import { jobCap } from "../jobs/pool.ts";
import {
  parseFileSync,
  type ParseInput,
  type ParsedFile,
} from "./parse-file.ts";
import { parseWithWorkers } from "./parse-workers.ts";
import type { WorkerJob } from "./worker-protocol.ts";

export { emptyParsed, parseFileSync, type ParsedFile } from "./parse-file.ts";

export type RepoParseInput = WorkerJob;

export function parseFilesSync(
  files: readonly ParseInput[],
  onTick?: (done: number, total: number) => void,
): Map<string, ParsedFile> {
  const out = new Map<string, ParsedFile>();
  const total = files.length;
  let done = 0;

  for (const file of files) {
    out.set(file.id, parseFileSync(file.absPath, file.id));
    done += 1;
    onTick?.(done, total);
  }

  return out;
}

export async function parseFiles(
  files: readonly ParseInput[],
  onTick?: (done: number, total: number) => void,
): Promise<Map<string, ParsedFile>> {
  const parsed = await parseFilesInPool(
    files.map((file) => ({ repo: "", fileId: file.id, absPath: file.absPath })),
    onTick,
  );

  return parsed[""] ?? new Map<string, ParsedFile>();
}

export async function parseFilesInPool(
  files: readonly RepoParseInput[],
  onTick?: (done: number, total: number) => void,
  onParseSpan?: (repo: string, ms: number) => void,
): Promise<Record<string, Map<string, ParsedFile>>> {
  const parsed = new Map<string, Map<string, ParsedFile>>();
  const spans = new Map<string, number>();
  let done = 0;
  const started = performance.now();

  await parseWithWorkers(
    files,
    Math.min(jobCap(), files.length),
    (result) => {
      const rows = parsed.get(result.repo) ?? new Map<string, ParsedFile>();
      rows.set(result.parsed.id, result.parsed);
      parsed.set(result.repo, rows);
      spans.set(result.repo, performance.now() - started);
      done += 1;
      onTick?.(done, files.length);
    },
  );

  for (const [repo, ms] of spans) onParseSpan?.(repo, ms);

  return Object.fromEntries(parsed);
}
