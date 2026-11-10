import type { IndexInputSnapshot } from "../fingerprint.ts";
import type { IndexRequest, IndexServiceEvent } from "../types.ts";
import type { IndexExecution, ServiceBudget } from "../types.ts";
import type { SharedSourceCapture } from "../../../ts-runtime/shared-files.ts";
import type { InputCaptureOptions } from "../input-files.ts";

export type Output = Extract<IndexServiceEvent, { type: "output" }>;

export type Subscriber = {
  requestId: string;
  emit: (event: IndexServiceEvent) => void;
  resolve: () => void;
  reject: (error: unknown) => void;
  closed: boolean;
};

export type Job = {
  id: string;
  key: string;
  request: IndexRequest;
  inputs?: IndexInputSnapshot;
  controller: AbortController;
  subscribers: Set<Subscriber>;
  history: { event: Output; bytes: number }[];
  historyBytes: number;
  state: "queued" | "running" | "settled";
};

export type JobResult = { success: true } | { success: false; error: unknown };

export type IndexSubscription = {
  jobId: string;
  done: Promise<void>;
  cancel: () => void;
};

export type CoordinatorOptions = {
  execute: IndexExecution;
  fingerprint?: (request: IndexRequest) => Promise<string>;
  budget: ServiceBudget;
  reuseSource?: (file: string, hash: string) => SharedSourceCapture | undefined;
  captureMemory?: InputCaptureOptions["captureMemory"];
};
