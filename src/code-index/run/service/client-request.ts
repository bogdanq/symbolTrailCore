import path from "node:path";
import { fileURLToPath } from "node:url";
import { runtimeEntry } from "../../../runtime-entry.ts";
import { indexHome } from "../../../index-home.ts";
import type { RootInput } from "../../file-graph/repo/repo-index.ts";
import type { IndexOptions } from "../pipeline/input.ts";
import type { IndexRequest } from "./types.ts";

export function createIndexRequest(
  roots: RootInput[],
  world: string,
  options: IndexOptions = {},
): IndexRequest {
  const environment: Record<string, string> = {};

  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined) environment[name] = value;
  }

  const {
    writeLifecycle: _writeLifecycle,
    signal: _signal,
    beforePublish: _beforePublish,
    ...serializable
  } = options;

  const runtime = runtimeEntry(
    // @ts-expect-error tsx исполняет исходник как ESM при общем tsconfig CommonJS.
    import.meta.url,
    "../pipeline/index.ts",
    "./index.mjs",
  );

  const cwd = path.resolve(options.cwd ?? process.cwd());

  return {
    cwd,
    world,
    roots: roots.map((root) => ({
      ...root,
      path: path.resolve(cwd, root.path),
    })),
    options: {
      writeCatalog: true,
      pruneRepos: true,
      rebuild: false,
      changedPaths: [],
      ...serializable,
      dataDir: indexHome(cwd, options.dataDir),
      blame: options.blame ?? false,
      vectors: options.vectors ?? false,
    },
    environment,
    runtime: fileURLToPath(runtime),
  };
}
