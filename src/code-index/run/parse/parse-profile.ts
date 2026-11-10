/** Метрики жизненного цикла пула не участвуют в планировании файлов. */
import { logOutput } from "../../../cli/output.ts";

export class ParseProfile {
  private readonly started = performance.now();
  private firstSubmitMs?: number;
  private firstResultMs?: number;
  private resultsMs?: number;
  private destroyStarted = 0;
  private completed = 0;
  private taskMs = 0;

  constructor(
    private readonly workers: number,
    private readonly jobs: number,
  ) {}

  submitted(): void {
    this.firstSubmitMs ??= performance.now() - this.started;
  }

  received(elapsedMs: number): void {
    this.firstResultMs ??= performance.now() - this.started;
    this.completed += 1;
    this.taskMs += elapsedMs;
  }

  resultsReady(): void {
    this.resultsMs = performance.now() - this.started;
  }

  destroying(): void {
    this.destroyStarted = performance.now();
  }

  finish(): void {
    const finished = performance.now();

    logOutput(
      `profile parse ${JSON.stringify({
        workers: this.workers,
        jobs: this.jobs,
        completed: this.completed,
        wallMs: finished - this.started,
        resultsMs: this.resultsMs ?? null,
        destroyMs: finished - this.destroyStarted,
        firstSubmitMs: this.firstSubmitMs ?? null,
        firstResultMs: this.firstResultMs ?? null,
        taskMs: this.taskMs,
      })}`,
    );
  }
}
