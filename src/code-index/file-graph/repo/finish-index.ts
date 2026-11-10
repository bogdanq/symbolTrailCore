/** Связывание разобранных файлов и распространение инвалидации между снимками. */
import type { IndexDb } from "../../../sqlite/store.ts";
import { readParsedFiles } from "../../../sqlite/store.ts";
import type { ParsedFile } from "../../run/parse/parse-pool.ts";
import { bindParsedFiles, bindResolutionFiles } from "../../run/parse/cache.ts";
import { invalidateWorld } from "../../run/snapshot/world-dependents.ts";
import { wireSnapshots } from "./wire-snapshots.ts";
import { toIndexRoot, type RepoIndex } from "./model.ts";
import type { RepoIndexWork } from "./parse-plan.ts";

export function finishRepoIndex(
  work: RepoIndexWork,
  db: IndexDb | undefined,
): RepoIndex {
  const { index, packs } = work;
  const { snapshots, parsed, plans, quiet } = index;

  if (!snapshots.some((snap) => !quiet[snap.name])) return index;

  const syntax: Record<string, Map<string, ParsedFile>> = {};

  for (const snap of snapshots) {
    const all = db
      ? readParsedFiles(
          db,
          snap.name,
          { metadataOnly: true },
        )
      : new Map<string, ParsedFile>();

    for (const id of all.keys()) {
      if (!snap.fileMap[id]) {
        all.delete(id);
      }
    }

    for (const [id, row] of parsed[snap.name] ?? []) {
      all.set(id, row);
    }

    syntax[snap.name] = all;
    bindParsedFiles(snap.fileMap, all);
  }

  wireSnapshots(
    snapshots,
    packs,
    syntax,
  );

  if (db) {
    invalidateWorld(
      db,
      snapshots,
      plans,
      quiet,
    );
  }

  for (const snap of snapshots) {
    const plan = plans[snap.name];

    if (plan) {
      bindResolutionFiles(
        snap.fileMap,
        new Set([...plan.files, ...(plan.resolve ?? [])]),
      );
    }

    else if (quiet[snap.name]) {
      bindResolutionFiles(snap.fileMap, new Set());
    }
  }

  index.meta.roots = snapshots.map(toIndexRoot);

  return index;
}
