import { logEvent } from "../../../cli/log.ts";
import {
  formatRepoPhases,
  formatSqlitePhase,
  type IndexProgress,
  type PhaseDurations,
} from "../storage/index-progress.ts";

export function finishReport(
  progress: IndexProgress,
  stats: {
    files: number;
    facts: number;
    edges: number;
    phases?: { name: string; phases: PhaseDurations }[];
    sqliteMs?: number;
  },
): void {
  progress.end();
  for (const row of stats.phases ?? []) logEvent(formatRepoPhases(row.name, row.phases));
  if (stats.sqliteMs != null) logEvent(formatSqlitePhase(stats.sqliteMs));
  logEvent("🔍 files", { "🔍 files": stats.files });
  logEvent("🔍 facts", { "🔍 facts": stats.facts });
  logEvent("🔍 file-edges", { "🔍 file-edges": stats.edges });
  logEvent("facts end write");
}
