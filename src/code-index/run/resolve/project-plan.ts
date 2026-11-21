/** Владение задаётся конфигурацией TS и окружением разрешения, а не именем снимка. */
import { createHash } from "node:crypto";
import path from "node:path";
import type ts from "typescript";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import type { SemanticContext, SemanticProject } from "./protocol.ts";
import type { SemanticTask } from "./task.ts";
import type { Configuration } from "../../ts-runtime/project-configurations.ts";
import { ProjectInventory } from "./project-inventory.ts";
import { ProjectDependencies } from "./project-dependencies.ts";
import { implicitProjectRoots } from "./project-roots.ts";
import { createProjectVisibility } from "./project-visibility.ts";

function projectIdentity(
  configuration: Configuration | undefined,
  configFile: string | undefined,
  cwd: string,
  environment: string,
): string {
  const identity = JSON.stringify({
    configFile: configFile,
    cwd: cwd,
    options: configuration
      ? { ...configuration.parsed.options, configFile: undefined }
      : undefined,
    environment: environment,
  });

  return createHash("sha256").update(identity).digest("hex");
}

class SemanticProjectPlan {
  readonly inventory: ProjectInventory;
  readonly links: ProjectDependencies;
  readonly projects: Record<string, SemanticProject> = {};
  readonly dependencies: Record<string, string[]>;
  private readonly projectOwners = new Map<string, string>();
  private readonly implicitRoots = new Map<string, ReadonlySet<string>>();
  private readonly implicitPackages = new Map<string, ReadonlySet<string>>();
  private readonly optionsByOwner = new Map<string, ts.CompilerOptions>();
  private readonly linkedProjects = new Set<string>();

  constructor(context: SemanticContext, snapshots: readonly RootSnapshot[]) {
    this.inventory = new ProjectInventory(context, snapshots);
    this.links = new ProjectDependencies(this.inventory, context);
    this.dependencies = this.links.dependencies;
  }

  planJob(job: SemanticTask): SemanticTask {
    const snapshot = this.inventory.roots.get(job.name);
    const file = snapshot?.fileMap[job.fileId];

    if (!snapshot || !file) return job;

    const configuration = this.inventory.fileConfigurations.get(
      `${job.name}\0${job.fileId}`,
    );

    const configFile = configuration?.file;
    const cwd = configFile ? path.dirname(configFile) : snapshot.path;

    const canonicalConfiguration = configFile
      ? this.inventory.fileKey(this.inventory.physicalPath(configFile))
      : undefined;

    const canonicalDirectory = this.inventory.fileKey(
      this.inventory.physicalPath(cwd),
    );

    const projectKey =
      canonicalConfiguration ?? `inferred:${canonicalDirectory}`;

    this.linkProject(
      job.name,
      projectKey,
      configuration?.parsed.options,
      cwd,
    );

    let owner = this.projectOwners.get(projectKey);

    if (!owner) {
      owner = projectIdentity(
        configuration,
        canonicalConfiguration,
        canonicalDirectory,
        this.inventory.environmentKey,
      );

      this.projectOwners.set(projectKey, owner);

      this.projects[owner] = {
        cwd,
        ...(configFile ? { configFile } : {}),
        files: configuration
          ? [...configuration.parsed.fileNames].sort()
          : [...(this.inventory.inferredFiles.get(snapshot.name) ?? [])],
        roots: [],
      };

      if (configuration)
        this.recordCompilerOptions(
          owner,
          projectKey,
          configuration.parsed.options,
          cwd,
        );
    }

    const project = this.projects[owner]!;

    if (!project.roots.includes(job.name)) project.roots.push(job.name);

    return { ...job, owner };
  }

  private recordCompilerOptions(
    owner: string,
    projectKey: string,
    options: ts.CompilerOptions,
    cwd: string,
  ): void {
    this.optionsByOwner.set(owner, options);

    this.implicitPackages.set(
      projectKey,
      implicitProjectRoots(
        { ...options, paths: {}, typeRoots: [] },
        this.inventory.snapshots,
        this.inventory.aliases,
        cwd,
      ),
    );
  }

  private linkProject(
    name: string,
    projectKey: string,
    options: ts.CompilerOptions | undefined,
    cwd: string,
  ): void {
    const linkedKey = `${name}\0${projectKey}`;

    if (!this.linkedProjects.has(linkedKey)) {
      let linked = this.implicitRoots.get(projectKey);

      if (!linked) {
        linked = implicitProjectRoots(
          options,
          this.inventory.snapshots,
          this.inventory.aliases,
          cwd,
        );

        this.implicitRoots.set(projectKey, linked);
      }

      this.dependencies[name] = [
        ...new Set([...(this.dependencies[name] ?? []), ...linked]),
      ];

      this.linkedProjects.add(linkedKey);
    }
  }

  finish(): void {
    for (const project of Object.values(this.projects)) {
      const included = new Set(project.roots);

      for (const file of project.files) {
        for (const root of this.inventory.fileRoots.get(
          this.inventory.fileKey(this.inventory.physicalPath(file)),
        ) ?? [])
          included.add(root);
      }

      project.roots = [...included].sort();
    }

    const visibleFiles = createProjectVisibility(
      this.inventory.snapshots,
      this.dependencies,
      this.links.referencesByFile,
      this.inventory.physicalPath,
      this.inventory.fileKey,
    );

    for (const [owner, project] of Object.entries(this.projects)) {
      const key = project.configFile
        ? this.inventory.fileKey(
            this.inventory.physicalPath(project.configFile),
          )
        : `inferred:${this.inventory.fileKey(this.inventory.physicalPath(project.cwd))}`;

      project.visibleFiles = visibleFiles(
        project,
        this.implicitPackages.get(key),
        this.optionsByOwner.get(owner),
      );
    }
  }
}

export function planSemanticProjects(
  context: SemanticContext,
  snapshots: readonly RootSnapshot[],
  jobs: readonly SemanticTask[],
): { context: SemanticContext; jobs: SemanticTask[] } {
  const plan = new SemanticProjectPlan(context, snapshots);

  const planned = jobs.map((job) => plan.planJob(job));

  plan.finish();

  return {
    context: {
      ...context,
      projects: plan.projects,
      dependencies: plan.dependencies,
    },
    jobs: planned,
  };
}
