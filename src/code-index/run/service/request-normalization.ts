import path from "node:path";
import { normalizeIndexExclusions } from "../../file-graph/index-path.ts";
import type { IndexRequest } from "./types.ts";

export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);

  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }

  if (typeof value === "function" || typeof value === "symbol")
    throw new Error("Index request contains a nonserializable value");

  return value;
}

export function normalizeIndexRequest(request: IndexRequest): IndexRequest {
  const cwd = path.resolve(request.cwd);

  const options = {
    ...request.options,
    ...(request.options.changedPaths
      ? {
          changedPaths: [
            ...new Set(
              request.options.changedPaths.map((file) =>
                path.resolve(cwd, file),
              ),
            ),
          ].sort(),
        }
      : {}),
  };

  return canonical({
    cwd,
    world: request.world,
    roots: request.roots.map((root) => ({
      ...root,
      path: path.resolve(cwd, root.path),
      ...(root.exclude !== undefined
        ? { exclude: normalizeIndexExclusions(root.exclude) }
        : {}),
    })),
    options,
    environment: { ...request.environment },
    runtime: path.resolve(cwd, request.runtime),
  }) as IndexRequest;
}
