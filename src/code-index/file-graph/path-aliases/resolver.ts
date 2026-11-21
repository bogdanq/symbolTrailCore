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
import { existingModule } from "../existing-module.ts";
import {
  JAVASCRIPT_EXTENSIONS,
  JAVASCRIPT_INDEX_FILES,
} from "../../lang/javascript/module-paths.ts";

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
  const system = capturedSystem(ts.sys);

  const configurations = new ProjectConfigurations(system, projectRoot);

  const contexts = new Map<
    string,
    { aliases: PathAliases; patterns: string[]; baseUrl?: string }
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
        // База подстановок paths может быть папкой конфига без настройки baseUrl.
        baseUrl: configuration?.parsed.options.baseUrl,
        patterns: Object.keys(aliases.paths).sort(
          (a, b) => b.length - a.length,
        ),
      };

      contexts.set(identity, context);
    }

    const mapped = mapAliasTargets(
      source,
      context.aliases,
      projectRoot,
      context.patterns,
    );

    if (
      context.baseUrl === undefined ||
      !source ||
      source.startsWith(".") ||
      path.isAbsolute(source) ||
      /^[a-z][a-z\d+.-]*:/i.test(source)
    )
      return mapped;

    // Существующая цель paths приоритетна, даже если лежит вне текущего индекса.
    if (
      mapped.some((candidate) =>
        existingModule(
          candidate,
          JAVASCRIPT_EXTENSIONS,
          JAVASCRIPT_INDEX_FILES,
          system.fileExists,
        ),
      )
    )
      return mapped;

    return [...new Set([...mapped, path.resolve(context.baseUrl, source)])];
  };
}
