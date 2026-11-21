import * as path from "node:path";
import type ts from "typescript";
import type { FileSystem } from "../fs.ts";
import { Project } from "../semantic/project.ts";
import { fileKey } from "../file-key.ts";
import { createFileSystem } from "./file-system.ts";
import { buildProjectProgram } from "./project-builder.ts";
import { projectGroups, type ProjectInput } from "./project-groups.ts";
import {
  programMemory,
  type ProgramMemoryStatistics,
} from "./program-memory.ts";

import type { BoundedSourceCache, SourceCache } from "./source-cache.ts";
import { Snapshot } from "./snapshot.ts";
import { CompilerReadSet } from "./read-set.ts";

export type { ProgramMemoryStatistics } from "./program-memory.ts";

type APIOptions = {
  cwd?: string;
  fs?: FileSystem;
  configFile?: string;
  trackDependencies?: boolean;
  sourceCache?: BoundedSourceCache;
};

type UpdateSnapshotParams = {
  openFiles?: readonly string[];
  reuse?: boolean;
  reuseWithoutDependencies?: boolean;
};

export class API {
  readonly options: APIOptions;
  readonly fs: ts.System;
  readonly cwd: string;
  programCount = 0;
  snapshot: Snapshot | undefined;
  private generation = 0;
  private openFiles: readonly string[] = [];
  private closed = false;
  private sources: SourceCache = new Map();
  private programs = new Map<string, ts.Program>();
  private readonly readSet: CompilerReadSet | undefined;
  readonly sourceStatistics = { created: 0, reused: 0 };
  programReuseCount = 0;

  private memory: ProgramMemoryStatistics = {
    liveProgramCount: 0,
    sourceFileCount: 0,
    sourceBytes: 0,
    configuredRootCount: 0,
  };

  constructor(options: APIOptions = {}) {
    this.options = options;
    this.cwd = path.resolve(options.cwd ?? process.cwd());
    const fs = createFileSystem(options.fs, this.cwd);

    if (options.trackDependencies !== false)
      this.readSet = new CompilerReadSet(fs, options.fs?.readFileVersion);

    this.fs = this.readSet?.fs ?? fs;
  }

  get dependencyReadCount(): number {
    return this.readSet?.size ?? 0;
  }

  get memoryStatistics(): ProgramMemoryStatistics {
    return { ...this.memory };
  }

  dependenciesUnchanged(indexedSource?: (file: string) => boolean): boolean {
    return this.readSet?.unchanged(indexedSource) ?? false;
  }

  updateSnapshot(params: UpdateSnapshotParams = {}): Snapshot {
    if (this.closed) throw new Error("TypeScript API is closed");

    const openFiles = params.openFiles ?? this.openFiles;

    if (
      params.reuse &&
      this.snapshot &&
      openFiles.length === this.openFiles.length &&
      openFiles.every((file, index) => file === this.openFiles[index]) &&
      (this.readSet?.unchanged() ?? params.reuseWithoutDependencies === true)
    ) {
      this.programReuseCount += this.snapshot.getProjects().length;

      return this.snapshot;
    }

    const reuseResolutions =
      this.readSet?.resolutionsUnchanged((file) =>
        this.sources.has(fileKey(file)),
      ) ?? false;

    this.openFiles = openFiles;
    this.readSet?.clear();

    const groups = projectGroups(
      this.fs,
      this.cwd,
      this.options.configFile,
      this.openFiles,
    );

    const { projects, files, sources } = this.buildProjects(
      groups,
      reuseResolutions,
    );

    this.snapshot = new Snapshot(
      projects,
      files,
      ++this.generation,
    );

    // После успешной сборки не удерживаем AST удалённых и больше не нужных файлов.
    this.sources = sources;

    this.programs = new Map(
      projects.map((project) => [
        fileKey(project.configFileName),
        project.program.raw,
      ]),
    );

    this.memory = programMemory(projects);

    return this.snapshot;
  }

  private buildProjects(
    groups: Iterable<ProjectInput>,
    reuseResolutions: boolean,
  ) {
    const projects: Project[] = [];
    const files = new Map<string, Project>();
    const sources: SourceCache = new Map();

    for (const group of groups) {
      const { program, configFileName } = buildProjectProgram(group, {
        cwd: this.cwd,
        fs: this.fs,
        sources,
        previousSources: this.sources,
        statistics: this.sourceStatistics,
        sourceCache: this.options.sourceCache,
        sourceVersion: (file) => {
          const version = this.options.fs?.readFileVersion?.(file);

          if (version !== undefined)
            this.readSet?.observeSourceVersion(file, version);

          return version;
        },
        previousProgram: reuseResolutions
          ? this.programs.get(
              fileKey(
                group.configuration?.file ??
                  path.join(this.cwd, "inferred.json"),
              ),
            )
          : undefined,
      });

      this.programCount += 1;

      const project = new Project(program, configFileName);
      projects.push(project);

      for (const file of group.open) files.set(fileKey(file), project);
    }

    return { projects, files, sources };
  }

  close(): void {
    if (this.closed) return;

    this.closed = true;
    this.snapshot?.dispose();
    this.snapshot = undefined;
    this.openFiles = [];
    this.sources.clear();
    this.programs.clear();
    this.readSet?.clear();

    this.memory = {
      liveProgramCount: 0,
      sourceFileCount: 0,
      sourceBytes: 0,
      configuredRootCount: 0,
    };
  }
}
