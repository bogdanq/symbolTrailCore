import type { Project } from "../../../ts-runtime/sync.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscWorld } from "../world.ts";
import { closeAfterSemanticFailure } from "../errors.ts";
import {
  disposeSessionConnection,
  type SessionConnection,
} from "./connection.ts";
import type { TscSession } from "./types.ts";

type SessionOptions = {
  connection: SessionConnection;
  root: string;
  firstFile: string;
  absToId: Map<string, string>;
  fileMap: Record<string, Node>;
  openIds?: ReadonlySet<string>;
  world?: TscWorld;
  strict: boolean;
};

function selectProjects(connection: SessionConnection, firstFile: string) {
  try {
    const projects = connection.snapshot.getProjects();

    const project =
      projects.length === 1
        ? projects[0]
        : (connection.snapshot.getDefaultProjectForFile(firstFile) ??
          projects[0]);

    return {
      project,
      soleProject: projects.length === 1 ? project : undefined,
    };
  }

  catch (error) {
    throw closeAfterSemanticFailure(error, () =>
      disposeSessionConnection(connection),
    );
  }
}

function projectReader(
  connection: SessionConnection,
  firstFile: string,
  project: Project,
  soleProject: Project | undefined,
): (file: string) => Project {
  const projects = new Map<string, Project>([[firstFile, project]]);

  return (file) => {
    if (soleProject) return soleProject;

    const cached = projects.get(file);

    if (cached) return cached;

    const selected =
      connection.snapshot.getDefaultProjectForFile(file) ?? project;

    projects.set(file, selected);

    return selected;
  };
}

function sessionHealth(connection: SessionConnection, project: Project): void {
  try {
    project.program.getConfigFileParsingDiagnostics();
  }

  catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    const failure = Object.assign(
      new Error(`TypeScript backend health check failed: ${detail}`),
      { cause: error },
    );

    const pooled = connection.pooled;

    throw pooled
      ? closeAfterSemanticFailure(failure, () => pooled.invalidate())
      : failure;
  }
}

function sessionCloser(connection: SessionConnection): () => void {
  let closed = false;

  return () => {
    if (closed) return;

    closed = true;

    if (connection.pooled) {
      connection.pooled.release();

      return;
    }

    disposeSessionConnection(connection);
  };
}

export function createTscSession(options: SessionOptions): TscSession | null {
  const {
    connection,
    root,
    firstFile,
    absToId,
    fileMap,
    openIds,
    world,
    strict,
  } = options;

  const { project, soleProject } = selectProjects(connection, firstFile);

  if (!project) {
    disposeSessionConnection(connection);

    if (strict)
      throw new Error(`TypeScript did not load a project for ${root}`);

    return null;
  }

  return {
    project,
    projectForFile: projectReader(
      connection,
      firstFile,
      project,
      soleProject,
    ),
    absToId,
    sources: {
      get(fileId) {
        const file = fileMap[fileId];

        if (!file || (openIds && !openIds.has(fileId))) return undefined;

        const owner = connection.snapshot.getDefaultProjectForFile(
          file.absPath,
        );

        const source = owner?.program.getSourceFile(file.absPath);

        return source?.text ?? connection.api.fs.readFile(file.absPath) ?? "";
      },
    },
    sourceLines: new Map(),
    ...(world ? { world } : {}),
    checkHealth: () => sessionHealth(connection, project),
    close: sessionCloser(connection),
  };
}
