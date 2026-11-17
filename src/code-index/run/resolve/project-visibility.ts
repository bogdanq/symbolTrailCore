/** Индекс доступных файлов строится один раз; каждый владелец обходит свои зависимости. */
import path from "node:path";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import { fileKey } from "../../ts-runtime/file-key.ts";
import type { SemanticProject } from "./protocol.ts";
import type { References } from "./project-references.ts";
import type ts from "typescript";

import { ProjectFileIndex } from "./project-file-index.ts";
import { dependencyClosure } from "./dependency-paths.ts";

export function createProjectVisibility(
  snapshots: readonly RootSnapshot[],
  dependencies: Readonly<Record<string, readonly string[]>>,
  references: ReadonlyMap<string, References>,
  physicalPath: (file: string) => string,
  key: (file: string) => string = fileKey,
): (
  project: SemanticProject,
  implicitRoots?: ReadonlySet<string>,
  options?: ts.CompilerOptions,
) => string[] {
  const index = new ProjectFileIndex(
    snapshots,
    references,
    physicalPath,
    key,
  );

  return (project, implicitRoots, options) => {
    const ownRoots = new Set(project.roots);

    const needed = dependencyClosure(
      project.roots,
      (name) => dependencies[name] ?? [],
    );

    const visible = new Set(
      project.files.map(
        (file) => index.paths.get(key(file)) ?? key(index.physicalPath(file)),
      ),
    );

    const directories = [...(options?.typeRoots ?? [])];

    for (const targets of Object.values(options?.paths ?? {})) {
      for (const target of targets)
        directories.push(
          path.resolve(options?.baseUrl ?? project.cwd, target.split("*")[0]!),
        );
    }

    for (const directory of directories) {
      for (const file of index.underPrefix(directory)) visible.add(file);
    }

    // Соседние пакеты могут поставлять ambient-типы и неоднозначные aliases.
    for (const root of needed) {
      if (ownRoots.has(root) && !implicitRoots?.has(root)) continue;

      for (const file of index.byRoot.get(root) ?? []) visible.add(file);
    }

    const reachable = dependencyClosure(
      visible,
      (file) => index.links.get(file) ?? [],
    );

    return [
      ...new Set(
        [...reachable].flatMap((file) => [
          file,
          ...(index.aliases.get(file) ?? []),
        ]),
      ),
    ].sort();
  };
}
