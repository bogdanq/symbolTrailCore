/** Исполнитель получает полные проекты и транзитивно нужные соседние снимки. */
import { dependencyClosure } from "./dependency-paths.ts";
import path from "node:path";
import { subsetSharedFiles } from "../../ts-runtime/shared-files.ts";
import type { SemanticContext } from "./protocol.ts";
import type { SemanticTask } from "./task.ts";
import { createFileKeyCache } from "../../ts-runtime/file-key.ts";

function workerSelection(
  context: SemanticContext,
  jobs: readonly SemanticTask[],
  key: (file: string) => string,
) {
  const owners = new Set(jobs.flatMap((job) => (job.owner ? [job.owner] : [])));
  const roots = new Set(jobs.map((job) => job.name));

  for (const owner of owners) {
    for (const root of context.projects?.[owner]?.roots ?? []) roots.add(root);
  }

  const needed = dependencyClosure(
    roots,
    (name) => context.dependencies?.[name] ?? [],
  );

  const visible = new Set<string>();
  let scoped = true;

  for (const owner of owners) {
    const files = context.projects?.[owner]?.visibleFiles;

    if (!files) scoped = false;

    else for (const file of files) visible.add(key(file));
  }

  return { owners, needed, visible, scoped };
}

function workerPaths(
  snapshots: SemanticContext["snapshots"],
  context: SemanticContext,
  owners: ReadonlySet<string>,
): string[] {
  const paths = new Set<string>();

  for (const snapshot of snapshots) {
    for (const file of Object.values(snapshot.fileMap)) paths.add(file.absPath);

    for (const file of Object.keys(snapshot.configuration ?? {})) {
      if (path.isAbsolute(file)) paths.add(file);
    }
  }

  for (const owner of owners) {
    for (const file of context.projects?.[owner]?.files ?? []) paths.add(file);

    const configuration = context.projects?.[owner]?.configFile;

    if (configuration) paths.add(configuration);
  }

  return [...paths];
}

export function contextForWorker(
  context: SemanticContext,
  jobs: readonly SemanticTask[],
): SemanticContext {
  if (!context.projects || !context.dependencies) return context;

  const key = createFileKeyCache();

  const { owners, needed, visible, scoped } = workerSelection(
    context,
    jobs,
    key,
  );

  const physical = new Map(context.sharedFiles?.aliases);

  const snapshots = context.snapshots
    .filter((snapshot) => needed.has(snapshot.name))
    .map((snapshot) =>
      scoped
        ? {
            ...snapshot,
            fileMap: Object.fromEntries(
              Object.entries(snapshot.fileMap).filter(([, file]) =>
                visible.has(
                  physical.get(key(file.absPath)) ?? key(file.absPath),
                ),
              ),
            ),
          }
        : snapshot,
    );

  return {
    snapshots,
    declarations: Object.fromEntries(
      snapshots.map((snapshot) => [
        snapshot.name,
        scoped
          ? Object.fromEntries(
              Object.entries(context.declarations[snapshot.name]!).filter(
                ([id]) => snapshot.fileMap[id] !== undefined,
              ),
            )
          : context.declarations[snapshot.name],
      ]),
    ),
    projects: Object.fromEntries(
      [...owners].map((owner) => [owner, context.projects![owner]!]),
    ),
    dependencies: Object.fromEntries(
      snapshots.map((snapshot) => [
        snapshot.name,
        context.dependencies![snapshot.name]!,
      ]),
    ),
    // Даже незагруженная запись запрещает доказывать неизменяемость одноимённого binding.
    ...(context.writeSites ? { writeSites: context.writeSites } : {}),
    ...(context.sharedFiles
      ? {
          sharedFiles: subsetSharedFiles(
            context.sharedFiles,
            workerPaths(
              snapshots,
              context,
              owners,
            ),
          ),
        }
      : {}),
  };
}
