/** Декларативный запрос к общему локальному координатору индексации. */
import type { RootInput } from "../../file-graph/repo/repo-index.ts";
import type { IndexOptions } from "../pipeline/input.ts";
import type { IndexInputSnapshot } from "./fingerprint.ts";

export type IndexRequest = {
  cwd: string;
  world: string;
  roots: RootInput[];
  options: Omit<IndexOptions, "signal" | "beforePublish" | "writeLifecycle">;
  environment: Record<string, string>;
  runtime: string;
};

export type IndexServiceEvent =
  | {
      type: "status";
      requestId: string;
      jobId: string;
      state: "queued" | "running" | "joined";
      reason?: string;
    }
  | { type: "output"; stream: "stdout" | "stderr"; text: string }
  | { type: "done"; requestId: string; jobId: string }
  | { type: "error"; requestId: string; message: string };

export type IndexExecution = (
  request: IndexRequest,
  signal: AbortSignal,
  emit: (event: Extract<IndexServiceEvent, { type: "output" }>) => void,
  inputs?: IndexInputSnapshot,
) => Promise<void>;

export type ServiceBudget = {
  jobs: number;
  memoryBytes: number;
};
