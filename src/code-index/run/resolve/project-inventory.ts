import { createHash } from "node:crypto";
import path from "node:path";
import ts from "typescript";
import {
  ProjectConfigurations,
  type Configuration,
} from "../../ts-runtime/project-configurations.ts";
import { createFileKeyCache } from "../../ts-runtime/file-key.ts";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { SemanticContext } from "./protocol.ts";
import { capturedSystem } from "../input/captured-sources.ts";
import { openSharedFileSystem } from "../../ts-runtime/shared-files.ts";
import { createFileSystem } from "../../ts-runtime/session/file-system.ts";

export class ProjectInventory {
  readonly fileKey = createFileKeyCache();
  private readonly physicalPaths = new Map<string, string>();
  private readonly configurations = new Map<string, ProjectConfigurations>();
  readonly roots: Map<string, RootSnapshot>;
  readonly fileConfigurations = new Map<string, Configuration | undefined>();
  readonly inferredFiles = new Map<string, string[]>();
  readonly fileRoots = new Map<string, Set<string>>();
  readonly aliases = new Map<string, Set<string>>();
  readonly environmentKey: string;
  readonly system: ts.System;
  private readonly sharedConfigurations: ProjectConfigurations | undefined;

  constructor(
    context: SemanticContext,
    readonly snapshots: readonly RootSnapshot[],
  ) {
    this.roots = new Map(
      snapshots.map((snapshot) => [snapshot.name, snapshot]),
    );

    this.system = capturedSystem(
      context.sharedFiles
        ? createFileSystem(
            openSharedFileSystem(context.sharedFiles),
            process.cwd(),
          )
        : ts.sys,
    );

    this.sharedConfigurations = process.env.FILEGRAPH_TSC_CONFIG
      ? undefined
      : new ProjectConfigurations(this.system, process.cwd());

    const environment = snapshots.map((snapshot) => ({
      name: snapshot.name,
      path: this.physicalPath(snapshot.path),
      pkg: snapshot.pkg,
      alias: snapshot.alias,
      sourceRoot: snapshot.sourceRoot,
      exposes: snapshot.exposes,
      federationName: snapshot.federationName,
    }));

    this.environmentKey = createHash("sha256")
      .update(JSON.stringify(environment))
      .digest("hex");

    for (const snapshot of snapshots) this.addSnapshot(snapshot);
  }

  readonly physicalPath = (file: string): string => {
    const previous = this.physicalPaths.get(file);

    if (previous !== undefined) return previous;

    const result = ts.sys.realpath?.(file) ?? path.resolve(file);
    this.physicalPaths.set(file, result);

    return result;
  };

  private addSnapshot(snapshot: RootSnapshot): void {
    let loader =
      this.sharedConfigurations ?? this.configurations.get(snapshot.path);

    if (!loader) {
      loader = new ProjectConfigurations(this.system, snapshot.path);
      this.configurations.set(snapshot.path, loader);
    }

    const inferred: string[] = [];

    for (const file of Object.values(snapshot.fileMap)) {
      const configuration = loader.forFile(file.absPath);

      this.fileConfigurations.set(
        `${snapshot.name}\0${file.id}`,
        configuration,
      );

      if (!configuration) inferred.push(file.absPath);

      const key = this.fileKey(this.physicalPath(file.absPath));
      const owners = this.fileRoots.get(key) ?? new Set<string>();
      owners.add(snapshot.name);
      this.fileRoots.set(key, owners);
      this.fileRoots.set(this.fileKey(file.absPath), owners);
    }

    this.inferredFiles.set(snapshot.name, inferred.sort());

    for (const alias of [
      snapshot.name,
      snapshot.pkg,
      snapshot.alias,
      snapshot.federationName,
    ]) {
      if (!alias) continue;

      const candidates = this.aliases.get(alias) ?? new Set<string>();
      candidates.add(snapshot.name);
      this.aliases.set(alias, candidates);
    }
  }
}
