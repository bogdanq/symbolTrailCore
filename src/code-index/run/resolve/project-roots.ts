import path from "node:path";
import type ts from "typescript";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import { fileKey } from "../../ts-runtime/file-key.ts";

export function implicitProjectRoots(
  options: ts.CompilerOptions | undefined,
  snapshots: readonly RootSnapshot[],
  aliases: ReadonlyMap<string, ReadonlySet<string>>,
  cwd: string,
): ReadonlySet<string> {
  const roots = new Set<string>();
  const packages = [...(options?.types ?? [])];

  if (options?.jsxImportSource) packages.push(options.jsxImportSource);

  if (options?.importHelpers) packages.push("tslib");

  for (const dependency of packages) {
    for (const root of aliases.get(dependency) ?? []) roots.add(root);
  }

  const directories = [...(options?.typeRoots ?? [])];

  for (const targets of Object.values(options?.paths ?? {})) {
    for (const target of targets)
      directories.push(
        path.resolve(options?.baseUrl ?? cwd, target.split("*")[0]!),
      );
  }

  for (const typeRoot of directories) {
    for (const snapshot of snapshots) {
      const relative = path.relative(fileKey(typeRoot), fileKey(snapshot.path));

      const containing = path.relative(
        fileKey(snapshot.path),
        fileKey(typeRoot),
      );

      const outside = (file: string) =>
        file.startsWith(`..${path.sep}`) ||
        file === ".." ||
        path.isAbsolute(file);

      if (outside(relative) && outside(containing)) continue;

      roots.add(snapshot.name);
    }
  }

  return roots;
}
