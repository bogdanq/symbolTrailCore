/** Inputs outside file-map can alter resolution without changing source bodies. */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type ts from "typescript";
import { resolutionConfigFiles } from "./path-aliases";
import { federationConfigFiles } from "./repo/federation-config.ts";
import { capturedSourceState } from "../run/input/captured-sources.ts";

function resolutionHash(file: string): string | null {
  const captured = capturedSourceState(file);

  if (captured.known) return captured.source?.hash ?? null;

  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

export function resolutionInputs(
  root: string,
  alias?: string,
  sourceRoot?: string,
  exposes?: Record<string, string>,
  federationName?: string,
  configFile?: string,
  contentHash?: (file: string) => string,
  system?: ts.System,
): Record<string, string | null> {
  const result: Record<string, string | null> = {};
  const src = path.resolve(root, "src");
  const hash = contentHash ?? resolutionHash;

  if (alias) result.alias = alias;

  if (sourceRoot) result.sourceRoot = sourceRoot;

  if (exposes !== undefined) result.exposes = JSON.stringify(exposes);

  if (federationName) result.federationName = federationName;

  result[`${src}/.`] = fs.existsSync(src) ? "directory-present" : null;

  for (const file of [
    ...resolutionConfigFiles(
      root,
      configFile,
      system,
    ),
    ...(exposes === undefined ? federationConfigFiles(root) : []),
  ]) {
    try {
      result[file] = hash(file);
    }

    catch (error: unknown) {
      if (error instanceof Error && "code" in error && error.code === "EISDIR")
        throw error;

      result[file] = null;
    }
  }

  return result;
}

export function resolutionChanged(
  root: string,
  previous: Record<string, string | null> | undefined,
  alias?: string,
  sourceRoot?: string,
  exposes?: Record<string, string>,
  federationName?: string,
): boolean {
  if (!previous) return true;

  return (
    JSON.stringify(
      resolutionInputs(
        root,
        alias,
        sourceRoot,
        exposes,
        federationName,
      ),
    ) !== JSON.stringify(previous)
  );
}
