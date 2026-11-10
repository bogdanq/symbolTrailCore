import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import type { runIndex } from "../pipeline/index.ts";
import { createIndexRequest, createIndexService } from "./client.ts";
import { createIndexExecution } from "./execution.ts";
import type { SourceRegistry } from "./sources.ts";
import type { IndexRequest } from "./types.ts";

export const budget = { jobs: 2, memoryBytes: 2 ** 40 };

export function fixture(test: TestContext) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "execution-guard-"));
  test.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const source = path.join(directory, "source.ts");
  const marker = path.join(directory, "published.txt");
  fs.writeFileSync(source, 'export const version = "A";');
  const environment: Record<string, string> = {};

  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined) environment[name] = value;
  }

  const runtime = fileURLToPath(
    // @ts-expect-error tsx исполняет тест как ESM при общем tsconfig CommonJS.
    new URL("../pipeline/index.ts", import.meta.url),
  );

  const request: IndexRequest = {
    cwd: directory,
    roots: [{ path: directory, name: "app" }],
    world: "app",
    options: { blame: false },
    environment,
    runtime,
  };

  const snapshot = {
    name: "app",
    path: directory,
    fileMap: {
      "source.ts": {
        id: "source.ts",
        absPath: source,
        in: [],
        out: [],
        exports: {},
      },
    },
  };

  return { request, source, marker, snapshot };
}

export async function runTestCommand(
  test: TestContext,
  request: IndexRequest,
  sources: SourceRegistry,
  pipeline: typeof runIndex,
) {
  const command = createIndexService({
    budget,
    sources,
    execute: createIndexExecution(
      sources,
      budget,
      pipeline,
    ),
  });

  test.after(() => command.close());

  await command.index(
    createIndexRequest(
      request.roots,
      request.world,
      { cwd: request.cwd, blame: false, vectors: false },
    ),
    { onEvent: () => {} },
  );

  return command;
}
