/** Выбор файлов для разбора по сохранённому состоянию и планам изменений. */
import type { LanguagePack } from "../../lang/types.ts";
import type { Node } from "../types.ts";
import type { ParsedFile } from "../../run/parse/parse-pool.ts";
import type { IndexChange } from "../../run/snapshot/changes.ts";
import {
  readStoredRepoState,
  scanContentChange,
  type IndexDb,
  type RepoWritePlan,
} from "../../../sqlite/store.ts";
import { openSnapshots } from "./open-snapshots.ts";
import {
  toIndexRoot,
  type RepoIndex,
  type RootInput,
  type RootSnapshot,
} from "./model.ts";

function filesToParse(
  change: IndexChange,
  snap: RootSnapshot,
  db: IndexDb | undefined,
): Node[] {
  if (change.kind === "quiet") return [];

  const files = Object.values(snap.fileMap);

  if (change.kind === "delta") {
    const parse = new Set(change.parse);

    return files.filter((file) => parse.has(file.id));
  }

  if (change.parseAll || !db) return files;

  const previous = readStoredRepoState(db, snap.name);

  if (!previous) return files;

  const pending = new Set([
    ...scanContentChange(snap.fileMap, previous).files,
    ...(previous.parseMissing ?? []),
  ]);

  return files.filter(
    (file) => pending.has(file.id) || !previous.files[file.id],
  );
}

export type RepoIndexWork = {
  index: RepoIndex;
  packs: LanguagePack[];
  files: Map<string, Node[]>;
  total: number;
};

export function prepareRepoIndex(
  roots: RootInput[],
  createPack: (projectRoot: string) => LanguagePack,
  db: IndexDb | undefined,
  blame = true,
): RepoIndexWork {
  const opened = openSnapshots(
    roots,
    createPack,
    db,
    blame,
  );

  const { snapshots, packs } = opened;
  const first = snapshots[0];

  if (!first) throw new Error("buildRepoIndex: no snapshots");

  const parsed: Record<string, Map<string, ParsedFile>> = {};
  const plans: Record<string, RepoWritePlan | null> = {};
  const quiet: Record<string, boolean> = {};
  const files = new Map<string, Node[]>();
  let total = 0;

  for (const snap of snapshots) {
    const change = opened.changes.get(snap.name) ?? { kind: "walk" as const };

    const pending = filesToParse(
      change,
      snap,
      db,
    );

    parsed[snap.name] = new Map();
    plans[snap.name] = change.kind === "delta" ? change.plan : null;
    quiet[snap.name] = change.kind === "quiet";
    files.set(snap.name, pending);
    total += pending.length;
  }

  return {
    index: {
      meta: { root: first.path, roots: snapshots.map(toIndexRoot) },
      snapshots,
      parsed,
      plans,
      quiet,
    },
    packs,
    files,
    total,
  };
}
