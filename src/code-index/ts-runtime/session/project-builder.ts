import * as path from "node:path";
import ts from "typescript";
import { compilerOptions } from "../compiler-options.ts";
import type { ProjectInput } from "./project-groups.ts";
import {
  sourceReader,
  type SourceCache,
  type SourceStatistics,
  type BoundedSourceCache,
} from "./source-cache.ts";

type ProjectEnvironment = {
  cwd: string;
  fs: ts.System;
  sources: SourceCache;
  previousSources: SourceCache;
  statistics?: SourceStatistics;
  sourceCache?: BoundedSourceCache;
  sourceVersion?: (file: string) => string | undefined;
  previousProgram?: ts.Program;
};

export function buildProjectProgram(
  input: ProjectInput,
  environment: ProjectEnvironment,
): { program: ts.Program; configFileName: string } {
  const { cwd, fs, sources, previousSources, statistics } = environment;
  const parsed = input.configuration?.parsed;

  const settings =
    parsed?.options ??
    compilerOptions({
      allowJs: true,
      checkJs: false,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.Preserve,
      types: [],
    });

  const host = ts.createCompilerHost(settings, true);
  host.getCurrentDirectory = () => cwd;
  host.fileExists = fs.fileExists;
  host.directoryExists = fs.directoryExists;
  host.readFile = fs.readFile;
  host.realpath = fs.realpath;
  host.getDirectories = fs.getDirectories;

  host.getSourceFile = sourceReader(
    fs,
    settings,
    sources,
    previousSources,
    statistics,
    environment.sourceCache,
    environment.sourceVersion,
  );

  const program = ts.createProgram({
    rootNames: parsed?.fileNames ?? input.open,
    options: settings,
    host,
    projectReferences: parsed?.projectReferences,
    configFileParsingDiagnostics: parsed?.errors,
    oldProgram: environment.previousProgram,
  });

  return {
    program,
    configFileName:
      input.configuration?.file ?? path.join(cwd, "inferred.json"),
  };
}
