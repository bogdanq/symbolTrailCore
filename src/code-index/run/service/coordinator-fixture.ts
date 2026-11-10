import type { IndexRequest } from "./types.ts";

export const BUDGET = { jobs: 3, memoryBytes: 512 * 1024 * 1024 };

export function gate() {
  let release!: () => void;

  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { promise, release };
}

export function request(world = "app"): IndexRequest {
  return {
    cwd: "/tmp/index-coordinator",
    runtime: "worker.ts",
    world,
    roots: [{ name: "app", path: "source" }],
    options: {},
    environment: {},
  };
}
