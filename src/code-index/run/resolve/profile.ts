/** Диагностика длительности TS-этапа включается только явным FILEGRAPH_PROFILE=1. */
import { logOutput } from "../../../cli/output.ts";
import type { PayloadWindow } from "./payload-window.ts";

export type ResolveProfile = {
  payloadWindow?: ReturnType<PayloadWindow["stats"]>;
  executor?: "inline" | "threads" | "processes";
  sharedFileCount?: number;
  sharedSourceBytes?: number;
  sharedSourceDigest?: string;
  schedule?: string;
  filesPerSession?: number;
  prepareFactsMs: number;
  prepareJobsMs: number;
  contextBuildMs: number;
  /** Неперекрывающиеся интервалы реального времени; merge/nativeSession не прибавляются к их сумме. */
  projectPlanningMs: number;
  sharedSourcesMs: number;
  workerAcquireMs: number;
  workerStartupMs: number;
  resolveWallMs: number;
  mergeMs: number;
  shutdownMs: number;
  totalMs: number;
  jobCount: number;
  workerCount: number;
  taskElapsedMs: number;
  rootContextOpens: number;
  rootContextCloses: number;
  nativeSessionCount: number;
  nativeSessionInitMs: number;
  workers: {
    index: number;
    pid?: number;
    threadId?: number;
    forkMs: number;
    initSendMs: number;
    initSendAckMs?: number;
    initMs?: number;
    readyMs?: number;
  }[];
  rootContexts: { name: string; opens: number; closes: number }[];
  nativeSessions: { name: string; pid?: number; milliseconds: number }[];
  workerMemory?: {
    pid?: number;
    threadId?: number;
    owners: string[];
    peakHeapBytes: number;
    peakExternalBytes: number;
    peakProgramCount: number;
    peakSourceFileCount: number;
    peakSourceBytes: number;
    peakConfiguredRootCount: number;
  }[];
};

export function createResolveProfile(): ResolveProfile | undefined {
  if (process.env.FILEGRAPH_PROFILE !== "1") return undefined;

  return {
    prepareFactsMs: 0,
    prepareJobsMs: 0,
    contextBuildMs: 0,
    projectPlanningMs: 0,
    sharedSourcesMs: 0,
    workerAcquireMs: 0,
    workerStartupMs: 0,
    resolveWallMs: 0,
    mergeMs: 0,
    shutdownMs: 0,
    totalMs: 0,
    jobCount: 0,
    workerCount: 0,
    taskElapsedMs: 0,
    rootContextOpens: 0,
    rootContextCloses: 0,
    nativeSessionCount: 0,
    nativeSessionInitMs: 0,
    workers: [],
    rootContexts: [],
    nativeSessions: [],
    workerMemory: [],
  };
}

export function writeResolveProfile(
  profile: ResolveProfile | undefined,
  started: number,
): void {
  if (!profile) return;

  profile.totalMs = performance.now() - started;
  logOutput(`profile ts ${JSON.stringify(profile)}`);
}
