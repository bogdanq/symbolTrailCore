import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { captureEnvironment } from "../helpers/environment.ts";

export function fixture(test: TestContext) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "semantic-publication-"),
  );

  const previousDirectory = process.cwd();

  const restore = captureEnvironment([
    "FILEGRAPH_JOBS",
    "FILEGRAPH_TSC_JOBS",
    "FILEGRAPH_TSC_EXECUTOR",
  ]);

  test.after(() => {
    process.chdir(previousDirectory);
    restore();
    test.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const roots = createRoots(directory, previousDirectory);
  initializeGit(directory);

  return {
    directory,
    roots,
    configuration,
    badWorker: path.join(directory, "bad-worker.mjs"),
  };
}

export type SemanticInput = ReturnType<typeof fixture>;

const configuration = {
  compilerOptions: {
    target: "ESNext",
    module: "ESNext",
    moduleResolution: "Bundler",
  },
  include: ["*.ts"],
};

function createRoots(directory: string, previousDirectory: string) {
  const roots = ["lib", "app"].map((name) => ({
    name,
    path: path.join(directory, name),
  }));

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  fs.writeFileSync(
    path.join(directory, ".gitignore"),
    "node_modules\n.SymbolTrail\nbad-worker.mjs\n",
  );

  for (const root of roots) writeRoot(root, configuration);

  fs.writeFileSync(
    path.join(roots[0]!.path, "index.ts"),
    "export function make() { return { precise() {} }; }",
  );

  fs.writeFileSync(
    path.join(roots[1]!.path, "index.ts"),
    'import { make } from "@x/lib";\nmake().precise();',
  );

  return roots;
}

function writeRoot(
  root: { name: string; path: string },
  configuration: object,
): void {
  fs.mkdirSync(root.path);

  fs.writeFileSync(
    path.join(root.path, "package.json"),
    JSON.stringify({ name: `@x/${root.name}` }),
  );

  fs.writeFileSync(
    path.join(root.path, "tsconfig.json"),
    JSON.stringify(configuration),
  );

  for (let file = 0; file < 64; file++) {
    fs.writeFileSync(
      path.join(root.path, `file-${file}.ts`),
      `export function make${file}() { return { exact${file}() {} }; }
make${file}().exact${file}();`,
    );
  }
}

function initializeGit(directory: string): void {
  const git = (args: string[]) =>
    execFileSync(
      "git",
      args,
      {
        cwd: directory,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

  git(["init", "-q"]);
  git(["config", "user.email", "fixture@example.test"]);
  git(["config", "user.name", "Fixture"]);
  git(["add", "."]);
  git(["commit", "-qm", "initial"]);
}
