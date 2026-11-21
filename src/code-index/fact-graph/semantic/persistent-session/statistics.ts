import type { API } from "../../../ts-runtime/sync.ts";
import type { ProgramMemoryStatistics } from "../../../ts-runtime/session/api.ts";
import type { Entry, SessionStatistics } from "./entry.ts";

export function addApiStatistics(result: SessionStatistics, api: API): void {
  result.astCreated += api.sourceStatistics.created;
  result.astReused += api.sourceStatistics.reused;
  result.programsCreated += api.programCount;
  result.programsReused += api.programReuseCount;
}

export function sessionMemory(
  entries: Iterable<Entry>,
): ProgramMemoryStatistics {
  const result: ProgramMemoryStatistics = {
    liveProgramCount: 0,
    sourceFileCount: 0,
    sourceBytes: 0,
    configuredRootCount: 0,
  };

  for (const entry of entries) {
    const memory = entry.api.memoryStatistics;
    result.liveProgramCount += memory.liveProgramCount;
    result.sourceFileCount += memory.sourceFileCount;
    result.sourceBytes += memory.sourceBytes;
    result.configuredRootCount += memory.configuredRootCount;
  }

  return result;
}
