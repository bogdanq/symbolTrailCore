import type { IndexRequest } from "./types.ts";

export function assertCommandEnvironment(request: IndexRequest): void {
  if (
    request.environment.FILEGRAPH_TSC_EXECUTOR &&
    request.environment.FILEGRAPH_TSC_EXECUTOR !== "threads"
  )
    throw new Error(
      "The shared index service requires thread executors; process executors belong to isolated runs",
    );

  const names = new Set([
    ...Object.keys(process.env),
    ...Object.keys(request.environment),
  ]);

  for (const name of names) {
    if (name === "FILEGRAPH_JOBS") continue;

    if (
      (/^(FILEGRAPH_|GIT_|TS_NODE_|NODE_)/.test(name) ||
        ["HOME", "PATH"].includes(name)) &&
      process.env[name] !== request.environment[name]
    )
      throw new Error(
        `Index request environment differs from its command: ${name}`,
      );
  }
}
