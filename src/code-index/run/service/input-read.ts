import { createHash } from "node:crypto";
import fs from "node:fs";
import { fileKey } from "../../ts-runtime/file-key.ts";
import { missingPath } from "../../ts-runtime/file-errors.ts";

export type FileVersion = {
  path: string;
  hash: string;
  mtimeNs: string;
  bytes?: Uint8Array;
  configurationText?: string;
};

export type InputReadStatistics = {
  files: number;
  readBytes: number;
  readMs: number;
  hashedBytes: number;
  hashMs: number;
  reusedFiles: number;
};

function unchanged(before: fs.BigIntStats, after: fs.BigIntStats): boolean {
  return (
    before.dev === after.dev &&
    before.ino === after.ino &&
    before.size === after.size &&
    before.mtimeNs === after.mtimeNs &&
    before.ctimeNs === after.ctimeNs
  );
}

function capturedVersion(
  input: {
    file: string;
    target: string;
    bytes: Buffer;
    before: fs.BigIntStats;
    after: fs.BigIntStats;
    started: number;
  },
  statistics: InputReadStatistics,
) {
  const { file, target, bytes, before, after, started } = input;
  statistics.readMs += performance.now() - started;

  if (!unchanged(before, after) || after.size !== BigInt(bytes.length))
    throw new Error(`Index input changed while fingerprinting: ${file}`);

  const hashStarted = performance.now();
  const hash = createHash("sha256").update(bytes).digest("hex");
  statistics.hashMs += performance.now() - hashStarted;
  statistics.files += 1;
  statistics.readBytes += bytes.length;
  statistics.hashedBytes += bytes.length;

  return {
    version: { path: target, hash, mtimeNs: after.mtimeNs.toString() },
    bytes,
  };
}

export function readInputVersion(
  file: string,
  target: string,
  statistics: InputReadStatistics,
) {
  const started = performance.now();
  const before = fs.statSync(target, { bigint: true });
  const bytes = fs.readFileSync(target);
  const after = fs.statSync(target, { bigint: true });

  return capturedVersion(
    { file, target, bytes, before, after, started },
    statistics,
  );
}

export async function readInputVersionAsync(
  file: string,
  target: string,
  statistics: InputReadStatistics,
) {
  const started = performance.now();
  const before = await fs.promises.stat(target, { bigint: true });
  const bytes = await fs.promises.readFile(target);
  const after = await fs.promises.stat(target, { bigint: true });

  return capturedVersion(
    { file, target, bytes, before, after, started },
    statistics,
  );
}

export function resolveInputAlias(
  alias: string,
  optional: boolean,
  missing: () => void,
): string | null {
  try {
    return fileKey(fs.realpathSync.native(alias));
  }

  catch (error) {
    if (!missingPath(error)) throw error;

    missing();

    if (!optional) throw error;

    return null;
  }
}

export async function resolveInputAliasAsync(
  alias: string,
  optional: boolean,
  missing: () => void,
): Promise<string | null> {
  try {
    return fileKey(await fs.promises.realpath(alias));
  }

  catch (error) {
    if (!missingPath(error)) throw error;

    missing();

    if (!optional) throw error;

    return null;
  }
}
