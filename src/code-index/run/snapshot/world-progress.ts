/** Учёт времени TSC сохраняет общий контракт событий для sync и async сборки. */
import type { SnapshotWork } from "./work.ts";

export type WorldTypesListener = (repo: string, phase: "start" | "end") => void;

/** Учитывает и показывает TSC родителя, который воркеры не измеряют. */
export function trackWorldTypes(
  works: SnapshotWork[],
  onTypes?: WorldTypesListener,
): WorldTypesListener {
  const byName = new Map(works.map((work) => [work.name, work]));
  const starts = new Map<string, number>();

  return (repo, phase) => {
    if (phase === "start") {
      starts.set(repo, performance.now());
    }

    else {
      const started = starts.get(repo);
      const work = byName.get(repo);

      if (started != null && work) {
        work.phases.tscMs += performance.now() - started;
        starts.delete(repo);
      }
    }

    onTypes?.(repo, phase);
  };
}
