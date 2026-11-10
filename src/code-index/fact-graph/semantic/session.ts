/** Одна сессия TSC на снимок; определения сопоставляются с каталогом file-map. */
import { SourceLines } from "../../source-lines.ts";
import type { Node } from "../../file-graph/types.ts";
import type { FactsMap } from "../model/types.ts";
import type { TscWorld } from "./world.ts";
import type { TscProjectScope } from "./persistent-session.ts";
import { normPath } from "../resolution/paths.ts";
import { sessionFiles } from "./session/files.ts";
import { openSessionConnection } from "./session/connection.ts";
import { createTscSession } from "./session/create.ts";
import type { TscSession } from "./session/types.ts";

export type { TscSession } from "./session/types.ts";

export function openTscSession(
  fileMap: Record<string, Node>,
  /** Нет множества — открыть все id. Иначе только их: остальные остаются в absToId для hit. */
  openIds?: ReadonlySet<string>,
  world?: TscWorld,
  strict = false,
  scope?: TscProjectScope,
): TscSession | null {
  const indexed = sessionFiles(fileMap, world);
  const root = indexed.root;

  if (!root) return null;

  const { absToId } = indexed;

  const openFiles = openIds
    ? indexed.files
        .filter((file) => openIds.has(file.id))
        .map((file) => file.absPath)
    : indexed.openFiles;

  if (openFiles.length === 0) return null;

  const projectFiles = scope?.openFiles ?? openFiles;

  const firstFile = openFiles[0];

  if (firstFile === undefined) return null;

  const connection = openSessionConnection({
    root,
    fileMap,
    world,
    scope,
    projectFiles,
    strict,
  });

  if (!connection) return null;

  return createTscSession({
    connection,
    root,
    firstFile,
    absToId,
    fileMap,
    openIds,
    world,
    strict,
  });
}

export function fileIdOfAbs(
  session: TscSession,
  absPath: string,
): string | undefined {
  absPath = session.world?.physicalPath(absPath) ?? absPath;
  const normalized = normPath(absPath);

  if (normalized.includes("/node_modules/")) return undefined;

  return session.absToId.get(normalized);
}

/** Файл определения и его факты; одинаковые file id соседних снимков не смешиваются. */
export function originFileOfAbs(
  session: TscSession,
  factsMap: FactsMap,
  absolutePath: string,
) {
  const local = fileIdOfAbs(session, absolutePath);

  if (local != null) {
    return { file: local, facts: factsMap[local]?.facts ?? [] };
  }

  const world = session.world;

  if (!world) return undefined;

  const target = world.files.get(normPath(world.physicalPath(absolutePath)));

  if (!target) return undefined;

  return {
    ...target,
    facts: world.facts[target.repo]?.[target.file]?.facts ?? [],
  };
}

/** Общий индекс строк для TSC, overrides и SCIP в пределах одной сессии. */
export function sourceLinesOf(
  session: TscSession,
  fileId: string,
): SourceLines {
  let lines = session.sourceLines.get(fileId);

  if (!lines) {
    lines = new SourceLines(session.sources.get(fileId) ?? "");
    session.sourceLines.set(fileId, lines);
  }

  return lines;
}
