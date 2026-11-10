import { API, type Snapshot } from "../../../ts-runtime/sync.ts";
import type { Node } from "../../../file-graph/types.ts";
import type { TscWorld } from "../world.ts";
import {
  persistentSession,
  persistentTscSessionsEnabled,
  type TscProjectScope,
} from "../persistent-session.ts";
import { closeAfterSemanticFailure } from "../errors.ts";

type SessionConnectionOptions = {
  root: string;
  fileMap: Record<string, Node>;
  world?: TscWorld;
  scope?: TscProjectScope;
  projectFiles: readonly string[];
  strict: boolean;
};

export type SessionConnection = {
  api: API;
  snapshot: Snapshot;
  pooled?: ReturnType<typeof persistentSession>;
};

export function disposeSessionConnection(connection: SessionConnection): void {
  try {
    connection.snapshot.dispose();
  }

  finally {
    if (connection.pooled) connection.pooled.invalidate();

    else connection.api.close();
  }
}

export function openSessionConnection(
  options: SessionConnectionOptions,
): SessionConnection | null {
  const { root, fileMap, world, scope, projectFiles, strict } = options;
  let api: API;
  let pooled: SessionConnection["pooled"];

  try {
    if (persistentTscSessionsEnabled()) {
      pooled = persistentSession(
        root,
        fileMap,
        world,
        scope,
      );

      api = pooled.api;
    }

    else api = new API({
        cwd: scope?.cwd ?? root,
        configFile: scope?.configFile,
        ...(world ? { fs: world.fs } : {}),
      });
  }

  catch (error) {
    if (strict) throw error;

    return null;
  }

  try {
    const snapshot = pooled
      ? pooled.update(projectFiles)
      : api.updateSnapshot({ openFiles: projectFiles });

    return { api, snapshot, pooled };
  }

  catch (error) {
    const failure = closeAfterSemanticFailure(error, () =>
      pooled ? pooled.invalidate() : api.close(),
    );

    if (strict) throw failure;

    return null;
  }
}
