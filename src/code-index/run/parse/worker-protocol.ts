/** Задание общей очереди и результат одного файла, включая имя репозитория. */
import type { ParsedFile, ParseSource } from "./parse-file.ts";

export type WorkerJob = {
  repo: string;
  absPath: string;
  fileId: string;
  source?: ParseSource;
};

export type WorkerResult = {
  repo: string;
  parsed: ParsedFile;
  elapsedMs: number;
  usage?: { threadId: number; bytes: number };
};

export type WorkerWireResult =
  | WorkerResult
  | (Omit<WorkerResult, "parsed"> & {
      parsed: Omit<ParsedFile, "facts" | "scopes">;
      body: Uint8Array;
    });
