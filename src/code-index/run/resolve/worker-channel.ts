import type {
  SemanticJob,
  SemanticRequest,
  SemanticResponse,
  SemanticResult,
} from "./protocol.ts";
import type { SemanticTask } from "./task.ts";
import type { PayloadWindow } from "./payload-window.ts";

export interface SemanticWorkerChannel {
  pid?: number;
  threadId?: number;
  on(event: "message", listener: (message: SemanticResponse) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "exit", listener: (code: number | null) => void): unknown;
  off?(
    event: "message",
    listener: (message: SemanticResponse) => void,
  ): unknown;
  off?(event: "error", listener: (error: Error) => void): unknown;
  off?(event: "exit", listener: (code: number | null) => void): unknown;
  send(
    message: SemanticRequest,
    callback: (error: Error | null) => void,
  ): unknown;
}

export type WorkerEvents = {
  stopped(): boolean;
  completed(): boolean;
  ready(): void;
  done(job: SemanticTask, result: SemanticResult): void;
  observe(message: SemanticResponse, pid?: number): void;
  fail(error: unknown): void;
};

export type DispatcherOptions = {
  materialize?: (task: SemanticTask) => SemanticJob;
  flow?: PayloadWindow;
  preferredRoot?: string | (() => string | undefined);
};

import type { createSemanticQueue } from "./job-queue.ts";
import type { ResolveProfile } from "./profile.ts";

export type DispatcherConfiguration = {
  worker: SemanticWorkerChannel;
  index: number;
  queue: ReturnType<typeof createSemanticQueue<SemanticTask>>;
  events: WorkerEvents;
  workerStarted: number;
  profile?: ResolveProfile;
  options: DispatcherOptions;
};
