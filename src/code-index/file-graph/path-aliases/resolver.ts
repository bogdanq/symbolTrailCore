import * as fs from "node:fs";
import * as path from "node:path";
import ts from "typescript";
import {
  ProjectConfigurations,
  type Configuration,
} from "../../ts-runtime/project-configurations.ts";
import { mapAliasTargets } from "./targets.ts";
import type { PathAliases } from "./types.ts";
import { capturedSystem } from "../../run/input/captured-sources.ts";

function aliasesFor(
  projectRoot: string,
  configuration: Configuration | undefined,
): PathAliases {
  if (configuration) {
    const options = configuration.parsed.options;
    const pathsBasePath = options.pathsBasePath;

    return {
      baseUrl:
        options.baseUrl ??
        (typeof pathsBasePath === "string"
          ? pathsBasePath
          : path.dirname(configuration.file)),
      paths: options.paths ?? {},
      allowFallback: false,
    };
  }

  const hasSrc = fs.existsSync(path.join(projectRoot, "src"));

  return {
    baseUrl: projectRoot,
    paths: hasSrc ? { "@/*": ["src/*"] } : { "@/*": ["./*"] },
  };
}

export function aliasResolve(
  projectRoot: string,
): (importerDir: string, source: string, importerFile?: string) => string[] {
  const configurations = new ProjectConfigurations(
    capturedSystem(ts.sys),
    projectRoot,
  );

  const contexts = new Map<
    string,
    { aliases: PathAliases; patterns: string[] }
  >();

  return (importerDir, source, importerFile) => {
    const identity = path.resolve(importerFile ?? importerDir);
    let context = contexts.get(identity);

    if (!context) {
      const configuration = importerFile
        ? configurations.forFile(importerFile)
        : configurations.forDirectory(importerDir);

      const aliases = aliasesFor(projectRoot, configuration);

      context = {
        aliases,
        patterns: Object.keys(aliases.paths).sort(
          (a, b) => b.length - a.length,
        ),
      };

      contexts.set(identity, context);
    }

    return mapAliasTargets(
      source,
      context.aliases,
      projectRoot,
      context.patterns,
    );
  };
}

export function loadPathAliases(
  projectRoot: string,
  importerDir = projectRoot,
): PathAliases {
  const configurations = new ProjectConfigurations(
    capturedSystem(ts.sys),
    projectRoot,
  );

  return aliasesFor(projectRoot, configurations.forDirectory(importerDir));
}
