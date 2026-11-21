import * as path from "node:path";
import type ts from "typescript";
import {
  ProjectConfigurations,
  type Configuration,
} from "../project-configurations.ts";
import { fileKey } from "../file-key.ts";

export type ProjectInput = {
  configuration?: Configuration;
  open: string[];
};

export function projectGroups(
  fs: ts.System,
  cwd: string,
  configFile: string | undefined,
  openFiles: readonly string[],
): IterableIterator<ProjectInput> {
  const configurations = new ProjectConfigurations(
    fs,
    cwd,
    configFile,
  );

  const groups = new Map<string, ProjectInput>();
  const explicit = configFile ?? process.env.FILEGRAPH_TSC_CONFIG;

  if (explicit) {
    const configuration = configurations.load(path.resolve(cwd, explicit));

    groups.set(fileKey(configuration.file), {
      configuration,
      open: [...openFiles],
    });
  }

  else {
    for (const file of openFiles) {
      const configuration = configurations.forFile(file);
      const identity = configuration ? fileKey(configuration.file) : "inferred";
      const group = groups.get(identity) ?? { configuration, open: [] };
      group.open.push(file);
      groups.set(identity, group);
    }
  }

  return groups.values();
}
