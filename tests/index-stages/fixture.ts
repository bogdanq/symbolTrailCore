import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { captureEnvironment } from "../helpers/environment.ts";

export type GitTrace = {
  event: string;
  sid: string;
  time: string;
  argv?: string[];
};

export function fixture(test: TestContext) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "index-stages-"));
  const previousDirectory = process.cwd();

  const restore = captureEnvironment([
    "FILEGRAPH_JOBS",
    "FILEGRAPH_PROFILE",
    "GIT_TRACE2_EVENT",
    "FILEGRAPH_TSC_EXECUTOR",
  ]);

  const tracePath = path.join(directory, "trace.jsonl");

  test.after(() => {
    process.chdir(previousDirectory);
    restore();
    test.mock.restoreAll();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const roots = createRoots(directory, previousDirectory);
  initializeGit(directory);

  const readTrace = (): GitTrace[] =>
    fs
      .readFileSync(tracePath, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as GitTrace);

  return { directory, roots, tracePath, readTrace };
}

export type StageInput = ReturnType<typeof fixture>;

function createRoots(directory: string, previousDirectory: string) {
  const roots = ["lib", "app"].map((name) => ({
    name,
    path: path.join(directory, name),
  }));

  for (const root of roots) fs.mkdirSync(root.path);

  fs.symlinkSync(
    path.join(previousDirectory, "node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );

  fs.writeFileSync(
    path.join(directory, ".gitignore"),
    "node_modules\n.SymbolTrail\ntrace.jsonl\n",
  );

  fs.writeFileSync(
    path.join(roots[0]!.path, "index.ts"),
    "export function make() { return { run() {} }; }\n",
  );

  fs.writeFileSync(
    path.join(roots[1]!.path, "index.ts"),
    'import { make } from "lib"; make().run();\n',
  );

  return roots;
}

function initializeGit(directory: string): void {
  const git = (args: string[]) =>
    execFileSync(
      "git",
      args,
      {
        cwd: directory,
        env: { ...process.env, GIT_TRACE2_EVENT: "" },
        stdio: "ignore",
      },
    );

  git(["init", "-q"]);
  git(["config", "user.name", "Stage Test"]);
  git(["config", "user.email", "stages@example.test"]);
  git(["add", "."]);
  git(["commit", "-qm", "initial"]);
}
