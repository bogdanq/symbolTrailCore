/** CPU и RSS процесса за время запроса; параллельные подписки не суммируются. */
export type IndexResourceProfile = {
  wallMs: number;
  userCpuMs: number;
  systemCpuMs: number;
  /** Выборочный максимум на интервале запроса. */
  peakRssBytes: number;
  /** Максимум ОС за всё время жизни процесса, включая предыдущие проходы. */
  processPeakRssBytes: number;
  rssSamples: number;
};

const RSS_SAMPLE_MS = 25;
const KIBIBYTE = 1024;

export function startIndexResourceProfile():
  { finish(): IndexResourceProfile } | undefined {
  if (process.env.FILEGRAPH_PROFILE !== "1") return undefined;

  const started = performance.now();
  const cpu = process.cpuUsage();
  let peakRssBytes = process.memoryUsage.rss();
  let rssSamples = 1;
  let finished: IndexResourceProfile | undefined;

  function sample(): void {
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage.rss());
    rssSamples += 1;
  }

  const timer = setInterval(sample, RSS_SAMPLE_MS);
  timer.unref();

  return {
    finish() {
      if (finished) return finished;

      clearInterval(timer);
      sample();
      const usage = process.cpuUsage(cpu);

      finished = {
        wallMs: performance.now() - started,
        userCpuMs: usage.user / 1000,
        systemCpuMs: usage.system / 1000,
        peakRssBytes,
        processPeakRssBytes: process.resourceUsage().maxRSS * KIBIBYTE,
        rssSamples,
      };

      return finished;
    },
  };
}
