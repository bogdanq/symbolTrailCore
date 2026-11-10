import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { runIndex } from "../../src/code-index/run/pipeline/index.ts";
import { indexDbRelative, openIndex } from "../../src/sqlite/store.ts";

function configureGit(git: (...args: string[]) => string): void {
  git("init", "-q");

  git(
    "config",
    "user.name",
    "Publication Fixture",
  );

  git(
    "config",
    "user.email",
    "publication@example.test",
  );
}

export function fixture(test: TestContext) {
  const host = fs.mkdtempSync(path.join(os.tmpdir(), "publication-version-"));
  const root = path.join(host, "source");
  fs.mkdirSync(root);
  const file = path.join(root, "index.ts");
  const previous = process.env.FILEGRAPH_JOBS;
  process.env.FILEGRAPH_JOBS = "1";

  test.after(() => {
    if (previous === undefined) delete process.env.FILEGRAPH_JOBS;

    else process.env.FILEGRAPH_JOBS = previous;

    fs.rmSync(host, { recursive: true, force: true });
  });

  const git = (...args: string[]) =>
    execFileSync(
      "git",
      args,
      {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).trim();

  configureGit(git);

  function put(name: string) {
    const text = `export function ${name}() { return '${name}'; }\n`;
    fs.writeFileSync(file, text);
    git("add", "index.ts");

    git(
      "commit",
      "-qm",
      name,
    );

    return text;
  }

  async function build(
    beforePublish?: () => Promise<void>,
    signal?: AbortSignal,
  ) {
    await runIndex(
      [{ path: root, name: "app" }],
      "app",
      {
        cwd: host,
        writeCatalog: false,
        blame: false,
        vectors: false,
        beforePublish,
        signal,
      },
    );
  }

  const open = () => openIndex(path.resolve(host, indexDbRelative("app")));

  return { file, root, git, put, build, open };
}
