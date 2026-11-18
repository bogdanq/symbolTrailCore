import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";
import { ProjectConfigurations } from "../../ts-runtime/project-configurations.ts";
import { capturedSystem } from "../../run/input/captured-sources.ts";

const CONFIG_NAMES = [
  "tsconfig.json",
  "jsconfig.json",
  "tsconfig.app.json",
  "tsconfig.base.json",
];

const MAX_ANCESTOR_DIRECTORIES = 8;
const MAX_DESCENDANT_DIRECTORIES = 80;

const UNAVAILABLE_PATH_CODES = new Set([
  "ENOENT",
  "ENOTDIR",
  "EACCES",
  "EPERM",
]);

function unavailablePath(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    UNAVAILABLE_PATH_CODES.has(error.code)
  );
}

function directoryEntries(directory: string): fs.Dirent[] {
  try {
    return fs.readdirSync(directory, { withFileTypes: true });
  }

  catch (error) {
    // Watcher допускает удалённые и недоступные каталоги при поиске конфигов.
    if (unavailablePath(error)) return [];

    throw error;
  }
}

function pathStat(file: string): fs.Stats | undefined {
  try {
    return fs.statSync(file);
  }

  catch (error) {
    if (unavailablePath(error)) return undefined;

    throw error;
  }
}

function isConfigName(file: string): boolean {
  return file === "jsconfig.json" || /^tsconfig.*\.json$/i.test(file);
}

function collectConfigs(
  directory: string,
  entries: readonly fs.Dirent[],
  found: Set<string>,
): void {
  for (const name of CONFIG_NAMES) {
    const file = path.join(directory, name);

    if (fs.existsSync(file)) found.add(file);
  }

  for (const entry of entries) {
    const { name } = entry;

    if (!isConfigName(name)) continue;

    const file = path.join(directory, name);

    if (entry.isFile() || (entry.isSymbolicLink() && pathStat(file)?.isFile()))
      found.add(file);
  }
}

/** Сначала предки корня, затем ограниченный обход без скрытых каталогов и зависимостей. */
function findConfigFiles(startDirectory: string): Set<string> {
  const found = new Set<string>();
  const rootEntries = directoryEntries(startDirectory);
  let directory = startDirectory;

  collectConfigs(
    startDirectory,
    rootEntries,
    found,
  );

  for (let hop = 1; hop < MAX_ANCESTOR_DIRECTORIES; hop += 1) {
    const parent = path.dirname(directory);

    if (parent === directory) break;

    collectConfigs(
      parent,
      directoryEntries(parent),
      found,
    );

    directory = parent;
  }

  const stack = [startDirectory];
  let steps = 0;

  while (stack.length && steps < MAX_DESCENDANT_DIRECTORIES) {
    steps += 1;
    const current = stack.pop();

    if (!current) break;

    const entries =
      current === startDirectory ? rootEntries : directoryEntries(current);

    if (current !== startDirectory)
      collectConfigs(
        current,
        entries,
        found,
      );

    for (const entry of entries) {
      const { name } = entry;

      if (name === "node_modules" || name.startsWith(".")) continue;

      const file = path.join(current, name);

      if (
        entry.isDirectory() ||
        (entry.isSymbolicLink() && pathStat(file)?.isDirectory())
      )
        stack.push(file);
    }
  }

  return found;
}

/** Имена неиспользуемых конфигов нужны watcher, разбирать их содержимое не требуется. */
export function resolutionConfigFiles(
  projectRoot: string,
  configFile?: string,
  system = capturedSystem(ts.sys),
): string[] {
  const configurations = new ProjectConfigurations(
    system,
    projectRoot,
    configFile,
  );

  configurations.forDirectory(projectRoot);

  for (const file of findConfigFiles(projectRoot)) {
    configurations.dependencies.add(file);

    const name = path.basename(file);

    if (name === "tsconfig.json" || name === "jsconfig.json")
      configurations.forDirectory(path.dirname(file));
  }

  configurations.dependencies.add(path.join(projectRoot, "package.json"));

  return [...configurations.dependencies].sort();
}
