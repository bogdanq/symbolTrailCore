/** Телеметрия Git-стадии: длительности фаз и интервал работы каждого репозитория. */
const PHASES = [
  "gitChecksMs",
  "fileBlameMs",
  "rangeAggregationMs",
  "commitMetadataMs",
] as const;

type Phase = (typeof PHASES)[number];
type Task = "check" | "blame" | "metadata";

export class BlameProfile {
  private readonly enabled = process.env.FILEGRAPH_PROFILE === "1";
  private readonly started = performance.now();
  private readonly checkpoints = new Map<Phase, number>();

  private readonly counts: Record<Task, number> = {
    check: 0,
    blame: 0,
    metadata: 0,
  };

  private readonly timings = new Map<
    string,
    { started: number; finished: number }
  >();

  private fileTaskMs = 0;

  constructor(private readonly onSpan?: (repo: string, ms: number) => void) {}

  async measure<T>(
    repo: string,
    kind: Task,
    task: () => Promise<T>,
  ): Promise<T> {
    if (!this.enabled && !this.onSpan) return task();

    const started = performance.now();
    const timing = this.timings.get(repo) ?? { started, finished: started };
    this.timings.set(repo, timing);

    if (this.enabled) this.counts[kind] += 1;

    try {
      return await task();
    }

    finally {
      timing.finished = performance.now();

      if (this.enabled && kind === "blame") {
        this.fileTaskMs += timing.finished - started;
      }
    }
  }

  checkpoint(phase: Phase): void {
    if (this.enabled) this.checkpoints.set(phase, performance.now());
  }

  finish(summary: {
    repositories: number;
    files: number;
    limit: number;
  }): void {
    for (const [repo, timing] of this.timings) {
      this.onSpan?.(repo, timing.finished - timing.started);
    }

    if (!this.enabled) return;

    const finished = performance.now();
    let previous = this.started;

    const phases = Object.fromEntries(
      PHASES.map((phase) => {
        const end = this.checkpoints.get(phase) ?? previous;
        const milliseconds = end - previous;
        previous = end;

        return [phase, milliseconds];
      }),
    );

    console.log(
      `profile git ${JSON.stringify({
        totalMs: finished - this.started,
        ...phases,
        resultMergeMs: finished - previous,
        ...summary,
        gitChecksStarted: this.counts.check,
        blameTasksStarted: this.counts.blame,
        metadataBatchesStarted: this.counts.metadata,
        fileTaskMs: this.fileTaskMs,
      })}`,
    );
  }
}
