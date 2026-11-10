import path from "node:path";
import { fileURLToPath } from "node:url";
import { wantBlame, wantVectors } from "../../../cli/args.ts";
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
    signal: _signal,
    beforePublish: _beforePublish,
    ...serializable
  } = options;

  const runtime = fileURLToPath(
    // @ts-expect-error tsx исполняет исходник как ESM при общем tsconfig CommonJS.
    new URL("../pipeline/index.ts", import.meta.url),
  );

  return {
    cwd: path.resolve(options.cwd ?? process.cwd()),
    world,
    roots: roots.map((root) => ({
      ...root,
      path: path.resolve(options.cwd ?? process.cwd(), root.path),
    })),
    options: {
      writeCatalog: true,
      pruneRepos: true,
      rebuild: false,
      changedPaths: [],
      ...serializable,
      blame: options.blame ?? wantBlame(),
      vectors: options.vectors ?? wantVectors(),
    },
    environment,
    runtime,
  };
}
