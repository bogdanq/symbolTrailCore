/** Открытие корней и выбор исходного состояния для построения файлового графа. */
import * as path from "path";
import { getAllFiles } from "../get-all-files.ts";
import type { LanguagePack } from "../../lang/types.ts";
import { createFileMap, createRelativePath } from "../nodes.ts";
import {
  selectIndexChange,
  skeletonMap,
  type IndexChange,
} from "../../run/snapshot/changes.ts";
import {
  readBlameFiles,
  readStoredRepoState,
  sanitizeWorldName,
  type IndexDb,
} from "../../../sqlite/store.ts";
import { invalidateDependents } from "../../run/snapshot/dependents.ts";
import { readPkgName } from "./pkg-exports.ts";
import { resolutionInputs } from "../watch.ts";
import type { RootInput, RootSnapshot } from "./model.ts";
import { indexExclusions } from "../index-path.ts";

export function snapshotName(input: RootInput): string {
  const abs = path.resolve(input.path);

  return sanitizeWorldName(input.name ?? path.basename(abs));
}

export function openSnapshots(
  roots: RootInput[],
  createPack: (projectRoot: string) => LanguagePack,
  db: IndexDb | undefined,
  blame = true,
): {
  snapshots: RootSnapshot[];
  packs: LanguagePack[];
  changes: Map<string, IndexChange>;
} {
  const seenNames = new Set<string>();
  const snapshots: RootSnapshot[] = [];
  const packs: LanguagePack[] = [];
  const changes = new Map<string, IndexChange>();

  for (const input of roots) {
    const absPath = path.resolve(input.path);
    const name = snapshotName({ ...input, path: absPath });

    if (seenNames.has(name)) throw new Error(`duplicate root name: ${name}`);

    seenNames.add(name);

    const configuration = resolutionInputs(
      absPath,
      input.alias,
      input.sourceRoot,
      input.exposes,
      input.federationName,
    );

    const pack = createPack(absPath);
    const exclusions = indexExclusions(input.exclude);
    const pkg = readPkgName(absPath, input.alias);
    const prev = db ? readStoredRepoState(db, name) : undefined;

    const storedBlame =
      blame && db && prev ? readBlameFiles(db, name) : undefined;

    const change = selectIndexChange({
      root: absPath,
      extensions: pack.extensions,
      prev,
      storedBlame,
      resolution: input,
      collectBlame: blame,
      exclusions,
    });

    if (db && prev && change.kind === "delta") {
      change.plan = invalidateDependents(
        db,
        name,
        prev,
        change.fileIds,
        change.plan,
      );
    }

    const fileMap =
      change.kind === "walk"
        ? createFileMap(
            createRelativePath(
              getAllFiles(
                absPath,
                pack.extensions,
                { exclusions },
              ),
              absPath,
            ),
          )
        : skeletonMap(absPath, change.fileIds);

    snapshots.push({
      name,
      path: absPath,
      configuration,
      ...(input.alias ? { alias: input.alias } : {}),
      ...(input.sourceRoot ? { sourceRoot: input.sourceRoot } : {}),
      ...(input.exposes !== undefined ? { exposes: input.exposes } : {}),
      ...(input.federationName ? { federationName: input.federationName } : {}),
      ...(pkg ? { pkg } : {}),
      fileMap,
    });

    packs.push(pack);
    changes.set(name, change);
  }

  return { snapshots, packs, changes };
}
