import path from "node:path";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { SemanticContext } from "./protocol.ts";
import { ProjectInventory } from "./project-inventory.ts";
import { projectReferences, type References } from "./project-references.ts";
import { relativeImportCandidates } from "./dependency-paths.ts";

export class ProjectDependencies {
  readonly dependencies: Record<string, string[]>;
  readonly referencesByFile = new Map<string, References>();
  private readonly packageRoots = new Map<string, ReadonlySet<string>>();

  constructor(
    private readonly inventory: ProjectInventory,
    private readonly context: SemanticContext,
  ) {
    this.dependencies = Object.fromEntries(
      inventory.snapshots.map((snapshot) => [snapshot.name, []]),
    );

    for (const snapshot of inventory.snapshots) this.addSnapshot(snapshot);
  }

  private rootsForPackage(source: string): ReadonlySet<string> {
    const previous = this.packageRoots.get(source);

    if (previous) return previous;

    const matched = new Set<string>();
    let prefix = source;

    while (prefix) {
      for (const root of this.inventory.aliases.get(prefix) ?? [])
        matched.add(root);

      const separator = prefix.lastIndexOf("/");

      if (separator < 0) break;

      prefix = prefix.slice(0, separator);
    }

    this.packageRoots.set(source, matched);

    return matched;
  }

  private referencedRoots(snapshot: RootSnapshot): Set<string> {
    const linked = new Set<string>();

    const references = projectReferences(
      snapshot.fileMap,
      this.inventory.system,
      this.referencesByFile,
      snapshot.context?.parsed,
    );

    for (const reference of references.paths) {
      for (const root of this.inventory.fileRoots.get(
        this.inventory.fileKey(this.inventory.physicalPath(reference)),
      ) ?? [])
        linked.add(root);
    }

    for (const reference of [...references.types, ...references.imports]) {
      for (const root of this.rootsForPackage(reference)) linked.add(root);
    }

    for (const imported of new Set(references.relativeImports)) {
      for (const candidate of relativeImportCandidates(imported)) {
        for (const root of this.inventory.fileRoots.get(
          this.inventory.fileKey(candidate),
        ) ?? [])
          linked.add(root);
      }
    }

    for (const alias of [
      snapshot.name,
      snapshot.pkg,
      snapshot.alias,
      snapshot.federationName,
    ]) {
      for (const root of alias ? (this.inventory.aliases.get(alias) ?? []) : [])
        linked.add(root);
    }

    linked.delete(snapshot.name);

    return linked;
  }

  private addSnapshot(snapshot: RootSnapshot): void {
    const linked = this.referencedRoots(snapshot);

    for (const file of Object.values(snapshot.fileMap)) {
      for (const edge of file.out) {
        if (edge.repo && edge.repo !== snapshot.name) linked.add(edge.repo);

        if (!edge.repo) {
          for (const root of this.inventory.fileRoots.get(
            this.inventory.fileKey(path.resolve(snapshot.path, edge.to)),
          ) ?? [])
            linked.add(root);
        }
      }
    }

    for (const group of Object.values(
      this.context.declarations[snapshot.name] ?? {},
    )) {
      for (const fact of group.facts) {
        if (fact.origin?.repo) linked.add(fact.origin.repo);

        if (fact.binding?.repo) linked.add(fact.binding.repo);
      }
    }

    this.dependencies[snapshot.name] = [...linked];
  }
}
