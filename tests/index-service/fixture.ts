import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { closeIndexService } from "../../src/code-index/run/service/client.ts";

// @ts-expect-error tsx исполняет тест как ESM при общем tsconfig CommonJS.
const TEST_FILE = fileURLToPath(import.meta.url);
export const WORKSPACE = path.resolve(path.dirname(TEST_FILE), "../..");
export const MEMORY_BYTES = 2 * 1024 * 1024 * 1024;

export function fixture(test: TestContext, rootsCount = 3) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "command-index-"));
  const previousDirectory = process.cwd();

  const settings: Record<string, string | undefined> = {
    FILEGRAPH_PROFILE: "1",
    FILEGRAPH_JOBS: "8",
    FILEGRAPH_TSC_JOBS: "8",
    FILEGRAPH_TSC_EXECUTOR: "threads",
    FILEGRAPH_PERSISTENT_TS: undefined,
    FILEGRAPH_TSC_SCHEDULE: undefined,
    FILEGRAPH_LOG: undefined,
  };

  const previous = new Map(
    Object.keys(settings).map((name) => [name, process.env[name]] as const),
  );

  for (const [name, value] of Object.entries(settings)) {
    if (value === undefined) delete process.env[name];

    else process.env[name] = value;
  }

  test.after(async () => {
    await closeIndexService();
    process.chdir(previousDirectory);

    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];

      else process.env[name] = value;
    }

    fs.rmSync(directory, { recursive: true, force: true });
  });

  fs.symlinkSync(
    path.join(WORKSPACE, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  const roots = createRoots(directory, rootsCount);

  return { directory, roots };
}

function createRoots(directory: string, rootsCount: number) {
  return Array.from({ length: rootsCount }, (_, index) => {
    const name = `repo-${index}`;
    const root = path.join(directory, name);
    fs.mkdirSync(root);

    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: `@fixture/${name}` }),
    );

    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          noLib: true,
          module: "ESNext",
          target: "ESNext",
          moduleResolution: "Bundler",
        },
        include: ["*.ts"],
      }),
    );

    fs.writeFileSync(
      path.join(root, "index.ts"),
      `export function make() { return { exact() { return ${index}; } }; }\nexport const value = make().exact();`,
    );

    return { name, path: root };
  });
}
