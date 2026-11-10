import ts from "typescript";
import { fileKey } from "../file-key.ts";
import type {
  BoundedSourceCache,
  CachedSource,
  SourceCache,
  SourceStatistics,
} from "./source-cache.ts";

type SourceRequest = {
  file: string;
  options: Parameters<ts.CompilerHost["getSourceFile"]>[1];
  shouldCreateNewSourceFile?: boolean;
};

type SourceReaderEnvironment = {
  fs: ts.System;
  current: SourceCache;
  previous: SourceCache;
  statistics?: SourceStatistics;
  shared?: BoundedSourceCache;
  sourceVersion?: (file: string) => string | undefined;
  settingsKey: string;
};

function sourceCompatible(
  cached: CachedSource | undefined,
  request: SourceRequest,
  settings: string,
): cached is CachedSource {
  const options = sourceOptions(request.options);

  return (
    !request.shouldCreateNewSourceFile &&
    cached?.source.fileName === request.file &&
    cached.settings === settings &&
    cached.languageVersion === options.languageVersion &&
    cached.impliedNodeFormat === options.impliedNodeFormat &&
    cached.jsDocParsingMode === options.jsDocParsingMode
  );
}

export function sourceReader(
  fs: ts.System,
  settings: ts.CompilerOptions,
  current: SourceCache,
  previous: SourceCache,
  statistics?: SourceStatistics,
  shared?: BoundedSourceCache,
  sourceVersion?: (file: string) => string | undefined,
): ts.CompilerHost["getSourceFile"] {
  // Остальные compilerOptions принадлежат Program; эти меняют module indicator AST.
  const settingsKey = JSON.stringify({
    module: settings.module,
    moduleDetection: settings.moduleDetection,
    jsx: settings.jsx,
  });

  const environment = {
    fs,
    current,
    previous,
    statistics,
    shared,
    sourceVersion,
    settingsKey,
  };

  return (file, options, _onError, shouldCreateNewSourceFile) =>
    readSourceFile({ file, options, shouldCreateNewSourceFile }, environment);
}

function readSourceFile(
  request: SourceRequest,
  environment: SourceReaderEnvironment,
): ts.SourceFile | undefined {
  const { file } = request;

  const {
    fs,
    current,
    previous,
    statistics,
    shared,
    sourceVersion,
    settingsKey,
  } = environment;

  const identity = fileKey(file);
  const key = sourceCacheKey(request, settingsKey);

  const compatible = (
    cached: CachedSource | undefined,
  ): cached is CachedSource =>
    sourceCompatible(
      cached,
      request,
      settingsKey,
    );

  let cached = current.get(identity) ?? previous.get(identity);

  if (!compatible(cached)) cached = shared?.get(key);

  const version = sourceVersion?.(file);

  const reuse = (source: CachedSource) => {
    current.set(identity, source);
    shared?.set(key, source);

    if (statistics) statistics.reused += 1;

    return source.source;
  };

  if (compatible(cached) && version !== undefined && cached.version === version)
    return reuse(cached);

  const text = fs.readFile(file);

  if (text === undefined) return undefined;

  // Имя определяет scriptKind; callback модуля определяется compilerOptions.
  if (compatible(cached) && cached.source.text === text) {
    return reuse({ ...cached, version });
  }

  const created = createSource(
    request,
    text,
    settingsKey,
    version,
  );

  if (statistics) statistics.created += 1;

  current.set(identity, created);
  shared?.set(key, created);

  return created.source;
}

function createSource(
  request: SourceRequest,
  text: string,
  settings: string,
  version: string | undefined,
): CachedSource {
  const options = sourceOptions(request.options);

  return {
    source: ts.createSourceFile(
      request.file,
      text,
      request.options,
      true,
    ),
    settings,
    version,
    languageVersion: options.languageVersion,
    impliedNodeFormat: options.impliedNodeFormat,
    jsDocParsingMode: options.jsDocParsingMode,
  };
}

function sourceCacheKey(request: SourceRequest, settings: string): string {
  const options = sourceOptions(request.options);

  return JSON.stringify([
    fileKey(request.file),
    settings,
    options.languageVersion,
    options.impliedNodeFormat,
    options.jsDocParsingMode,
  ]);
}

function sourceOptions(
  options: SourceRequest["options"],
): ts.CreateSourceFileOptions {
  return typeof options === "number" ? { languageVersion: options } : options;
}
