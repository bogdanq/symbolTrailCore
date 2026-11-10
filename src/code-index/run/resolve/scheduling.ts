/** Файловые исполнители используют общий CPU-бюджет с явным переопределением TSC. */
import { jobCap } from "../jobs/pool.ts";
import type { SemanticSchedule } from "./job-queue.ts";

export type SemanticResolveOptions = {
  jobs?: number;
  workerURL?: URL;
  executor?: SemanticExecutor;
  schedule?: SemanticSchedule;
  /** Ориентир нагрузки на одну реплику; владельцы проекта делят общую очередь файлов. */
  filesPerSession?: number;
};

export type SemanticExecutor = "threads" | "processes";

export function semanticExecutor(
  requested?: SemanticExecutor,
): SemanticExecutor {
  const executor = requested ?? process.env.FILEGRAPH_TSC_EXECUTOR ?? "threads";

  if (executor === "threads" || executor === "processes") return executor;

  throw new Error(`Unsupported FILEGRAPH_TSC_EXECUTOR: ${executor}`);
}

export function semanticSchedule(
  requested?: SemanticSchedule,
): SemanticSchedule {
  const schedule = requested ?? (process.env.FILEGRAPH_TSC_SCHEDULE || "roots");

  switch (schedule) {
    case "roots":
    case "files":
    case "affinity":
      return schedule;
    default:
      throw new Error(`Unsupported FILEGRAPH_TSC_SCHEDULE: ${schedule}`);
  }
}

export function semanticJobs(requested?: number): number {
  const raw = requested ?? Number(process.env.FILEGRAPH_TSC_JOBS || jobCap());
  const jobs = Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 1;

  return Math.max(1, Math.min(jobCap(), jobs));
}
