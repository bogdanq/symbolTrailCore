/** Обнаружение рабочего дерева и кеш команд в пределах одной сборки. */
import * as fs from "node:fs";
import * as path from "node:path";
import { runGit, type GitRun } from "../git-run.ts";

type Repository = {
  root: string;
  commands: Map<string, GitRun>;
  ancestors?: ReadonlySet<string> | null;
};

export type Binding = { repository: Repository; prefix: string };

const OVERRIDE_VARIABLES = [
  "GIT_DIR",
  "GIT_COMMON_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CEILING_DIRECTORIES",
  "GIT_DISCOVERY_ACROSS_FILESYSTEM",
];

function deviceOf(directory: string): number | undefined {
  try {
    return fs.statSync(directory).dev;
  }

  catch {
    return undefined;
  }
}

export class GitReadSession {
  private readonly bindings = new Map<string, Binding | null>();
  private readonly repositories = new Map<string, Repository | null>();

  binding(cwd: string): Binding | null {
    if (OVERRIDE_VARIABLES.some((key) => process.env[key] !== undefined)) {
      return null;
    }

    let absolute: string;

    try {
      absolute = fs.realpathSync(cwd);
    }

    catch {
      return null;
    }

    if (this.bindings.has(absolute)) return this.bindings.get(absolute)!;

    let candidate = absolute;

    const device = deviceOf(absolute);

    if (device === undefined) return null;

    while (!fs.existsSync(path.join(candidate, ".git"))) {
      const parent = path.dirname(candidate);

      if (candidate === parent) {
        this.bindings.set(absolute, null);

        return null;
      }

      candidate = parent;

      if (deviceOf(candidate) !== device) {
        this.bindings.set(absolute, null);

        return null;
      }
    }

    let repository = this.repositories.get(candidate);

    if (repository === undefined) {
      const found = runGit(candidate, ["rev-parse", "--show-toplevel"]);
      const root = found?.code === 0 ? found.stdout.replace(/\r?\n$/, "") : "";
      repository = root ? { root, commands: new Map() } : null;
      this.repositories.set(candidate, repository);
    }

    if (!repository) {
      this.bindings.set(absolute, null);

      return null;
    }

    const relative = path.relative(repository.root, absolute);

    if (
      relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative)
    ) {
      this.bindings.set(absolute, null);

      return null;
    }

    const binding = {
      repository,
      prefix: relative ? `${relative.split(path.sep).join("/")}/` : "",
    };

    this.bindings.set(absolute, binding);

    return binding;
  }
}

export function cachedRun(
  repository: Repository,
  args: string[],
  maxBuffer?: number,
): GitRun {
  const key = JSON.stringify([args, maxBuffer]);

  if (repository.commands.has(key)) return repository.commands.get(key)!;

  const result = runGit(
    repository.root,
    args,
    maxBuffer,
  );

  repository.commands.set(key, result);

  return result;
}

export function readHead(repository: Repository): string | null {
  const result = cachedRun(repository, ["rev-parse", "HEAD"]);

  return result?.code === 0 ? result.stdout.trim() || null : null;
}
