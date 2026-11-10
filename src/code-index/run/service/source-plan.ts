import fs from "node:fs";
import { fileKey } from "../../ts-runtime/file-key.ts";
import {
  readSharedSource,
  type SharedSourceCapture,
  type SharedSourcePlan,
  type SharedSourceReader,
} from "../../ts-runtime/shared-files.ts";

export type ResolvedPlan = {
  aliases: [string, string][];
  hashes: Map<string, string>;
  captures: Map<string, SharedSourceCapture>;
};

export function resolvePlan(
  plan: SharedSourcePlan,
  reader?: SharedSourceReader,
): ResolvedPlan {
  const expected = expectedVersions(plan);

  const aliases = new Map<string, string>();
  const captures = new Map<string, SharedSourceCapture>();

  for (const file of plan.files) {
    const alias = fileKey(file);

    if (aliases.has(alias)) continue;

    const captured = reader?.(file);
    const target = fileKey(captured?.path ?? fs.realpathSync.native(file));

    if (!captured && !fs.statSync(target).isFile())
      throw new Error(`Shared source path is not a file: ${file}`);

    aliases.set(alias, target);

    if (captured) {
      const previous = captures.get(target);

      if (previous && previous.hash !== captured.hash)
        throw new Error(`Conflicting shared source aliases: ${file}`);

      captures.set(target, captured);
    }
  }

  const hashes = new Map<string, string>();
  const targets = new Set(aliases.values());

  for (const [file, hash] of expected) {
    const target = aliases.get(file) ?? (targets.has(file) ? file : undefined);

    if (target === undefined)
      throw new Error(`Shared source version is outside the file set: ${file}`);

    const previous = hashes.get(target);

    if (previous !== undefined && previous !== hash)
      throw new Error(`Conflicting shared source aliases: ${file}`);

    hashes.set(target, hash);
  }

  completeVersions(
    targets,
    captures,
    hashes,
  );

  return {
    aliases: [...aliases].sort(([left], [right]) => left.localeCompare(right)),
    hashes,
    captures,
  };
}

export function sourceKey(plan: ResolvedPlan): string {
  return JSON.stringify([
    plan.aliases,
    [...plan.hashes].sort(([left], [right]) => left.localeCompare(right)),
  ]);
}

function expectedVersions(plan: SharedSourcePlan) {
  const expected = new Map<string, string>();

  for (const [file, hash] of plan.versions) {
    const key = fileKey(file);
    const normalized = hash.toLowerCase();
    const previous = expected.get(key);

    if (!/^[a-f0-9]{64}$/.test(normalized))
      throw new Error(`Invalid shared source hash: ${file}`);

    if (previous !== undefined && previous !== normalized)
      throw new Error(`Conflicting shared source versions: ${file}`);

    expected.set(key, normalized);
  }

  return expected;
}

function completeVersions(
  targets: Set<string>,
  captures: Map<string, SharedSourceCapture>,
  hashes: Map<string, string>,
): void {
  for (const target of targets) {
    const captured = captures.get(target);
    const expected = hashes.get(target);

    if (captured && expected !== undefined && captured.hash !== expected)
      throw new Error(`Source changed before the TS snapshot: ${target}`);

    if (expected === undefined) {
      const source = captured ?? readSharedSource(target);
      captures.set(target, source);

      if (fileKey(source.path) !== target)
        throw new Error(
          `Source alias changed before the TS snapshot: ${target}`,
        );

      hashes.set(target, source.hash);
    }
  }
}
