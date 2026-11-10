import type { Project } from "../semantic/project.ts";
import { fileKey } from "../file-key.ts";

export class Snapshot {
  private projects: readonly Project[] | undefined;

  constructor(
    projects: readonly Project[],
    private readonly files: Map<string, Project>,
    readonly id: number,
  ) {
    this.projects = projects;
  }

  getProjects(): readonly Project[] {
    if (!this.projects) throw new Error("Snapshot is disposed");

    return this.projects;
  }

  getDefaultProjectForFile(file: string): Project | undefined {
    return (
      this.files.get(fileKey(file)) ??
      this.projects?.find((project) => project.program.getSourceFile(file))
    );
  }

  getProject(file: string): Project | undefined {
    return this.projects?.find(
      (project) => fileKey(project.configFileName) === fileKey(file),
    );
  }

  dispose(): void {
    // API остаётся живым; старое поколение checker больше не удерживается снимком.
    this.projects = undefined;
    this.files.clear();
  }
}
