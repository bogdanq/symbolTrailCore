/** Индекс доступных файлов строится один раз; каждый владелец обходит свои зависимости. */
import path from "node:path";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import { fileKey } from "../../ts-runtime/file-key.ts";
import type { References } from "./project-references.ts";

import { relativeImportCandidates } from "./dependency-paths.ts";

export class ProjectFileIndex {
  readonly paths = new Map<string, string>();
  readonly aliases = new Map<string, Set<string>>();
  readonly links = new Map<string, Set<string>>();
  readonly byRoot = new Map<string, Set<string>>();
  private readonly roots: Map<string, RootSnapshot>;
  private readonly packageRoots = new Map<string, Set<string>>();
  private readonly prefixes = new Map<string, readonly string[]>();
  private readonly orderedPaths: string[];

  constructor(
    snapshots: readonly RootSnapshot[],
    private readonly references: ReadonlyMap<string, References>,
    readonly physicalPath: (file: string) => string,
    private readonly key: (file: string) => string = fileKey,
  ) {
    this.roots = new Map(
      snapshots.map((snapshot) => [snapshot.name, snapshot]),
    );

    for (const snapshot of snapshots) this.addSnapshot(snapshot);

    for (const snapshot of snapshots) this.addLinks(snapshot);

    this.orderedPaths = [...new Set(this.paths.values())].sort();
  }

  private addSnapshot(snapshot: RootSnapshot): void {
    const files = new Set<string>();

    for (const file of Object.values(snapshot.fileMap)) {
      const canonical = this.key(this.physicalPath(file.absPath));
      const logical = this.key(file.absPath);
      this.paths.set(logical, canonical);
      this.paths.set(canonical, canonical);
      const names = this.aliases.get(canonical) ?? new Set<string>();
      names.add(logical);
      this.aliases.set(canonical, names);
      files.add(canonical);
    }

    this.byRoot.set(snapshot.name, files);

    for (const name of [
      snapshot.name,
      snapshot.pkg,
      snapshot.alias,
      snapshot.federationName,
    ]) {
      if (!name) continue;

      const matches = this.packageRoots.get(name) ?? new Set<string>();
      matches.add(snapshot.name);
      this.packageRoots.set(name, matches);
    }
  }

  private addLinks(snapshot: RootSnapshot): void {
    for (const file of Object.values(snapshot.fileMap)) {
      const canonical = this.paths.get(this.key(file.absPath))!;
      const selected = this.links.get(canonical) ?? new Set<string>();

      const add = (candidate: string) => {
        const target = this.paths.get(this.key(candidate));

        if (target) selected.add(target);
      };

      for (const edge of file.out) {
        const target = this.roots.get(edge.repo ?? snapshot.name);
        const node = target?.fileMap[edge.to];

        add(
          node?.absPath ?? path.resolve(target?.path ?? snapshot.path, edge.to),
        );
      }

      const metadata = this.references.get(file.absPath);

      // Собственный пакет тоже может поставлять ambient-типы вне rootNames.
      for (const imported of [
        ...(metadata?.types ?? []),
        ...(metadata?.imports ?? []),
      ]) {
        let name = imported;

        while (name) {
          for (const root of this.packageRoots.get(name) ?? []) {
            for (const target of this.byRoot.get(root) ?? [])
              selected.add(target);
          }

          const separator = name.lastIndexOf("/");

          if (separator < 0) break;

          name = name.slice(0, separator);
        }
      }

      for (const reference of metadata?.paths ?? []) add(reference);

      for (const imported of metadata?.relativeImports ?? []) {
        for (const candidate of relativeImportCandidates(imported))
          add(candidate);
      }

      this.links.set(canonical, selected);
    }
  }

  underPrefix(prefix: string): readonly string[] {
    const normalized = this.key(this.physicalPath(prefix));
    const cached = this.prefixes.get(normalized);

    if (cached) return cached;

    let start = 0;
    let end = this.orderedPaths.length;

    while (start < end) {
      const middle = Math.floor((start + end) / 2);

      if (this.orderedPaths[middle]! < normalized) start = middle + 1;

      else end = middle;
    }

    const files: string[] = [];

    while (this.orderedPaths[start]?.startsWith(normalized))
      files.push(this.orderedPaths[start++]!);

    this.prefixes.set(normalized, files);

    return files;
  }
}
