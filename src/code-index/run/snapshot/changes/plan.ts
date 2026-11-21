import type { StoredRepoState } from "../../../../sqlite/store.ts";
import {
  INDEX_CHANGE_KIND,
  type FileInventory,
  type FileProbe,
  type IndexChange,
  type ListedPaths,
} from "./model.ts";

type PlanInput = {
  prev: StoredRepoState;
  inventory: FileInventory;
  blame: ReadonlySet<string>;
  list: ListedPaths;
  resolveAll: boolean;
};

function unique(ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort();
}

function classifyContents(input: PlanInput, probe: FileProbe) {
  const { prev, inventory, list } = input;
  const gone = new Set(inventory.gone);
  const alive = new Set(inventory.alive);
  const blame = new Set(input.blame);
  const commitDiff = new Set(list.commitDiff);
  const files: string[] = [];
  const stamps: string[] = [];

  for (const id of inventory.touch) {
    if (gone.has(id)) continue;

    const hash = probe.hash(id);

    if (!hash) {
      gone.add(id);
      alive.delete(id);
      continue;
    }

    alive.add(id);
    const stored = prev.files[id];

    if (
      stored?.contentHash &&
      stored.contentHash === hash &&
      !inventory.parseMissing.has(id)
    ) {
      const stamp = probe.stamp(id);

      if (
        stamp &&
        (stored.size !== stamp.size || stored.mtimeNs !== stamp.mtimeNs)
      )
        stamps.push(id);

      if (commitDiff.has(id)) blame.add(id);

      continue;
    }

    files.push(id);
    blame.add(id);
  }

  for (const id of gone) blame.delete(id);

  return { gone, alive, blame, files, stamps };
}

export function planIndexChange(
  input: PlanInput,
  probe: FileProbe,
): IndexChange {
  const { inventory, prev, resolveAll } = input;

  if (
    !inventory.touch.size &&
    !inventory.gone.size &&
    !input.blame.size &&
    !resolveAll
  )
    return { kind: INDEX_CHANGE_KIND.quiet, fileIds: Object.keys(prev.files) };

  const { gone, alive, blame, files, stamps } = classifyContents(input, probe);

  // Git повторяет dirty/untracked пути; совпавший хеш сам по себе не требует записи.
  if (
    !files.length &&
    !stamps.length &&
    !gone.size &&
    !blame.size &&
    !resolveAll
  )
    return { kind: INDEX_CHANGE_KIND.quiet, fileIds: [...alive] };

  const fileSet = new Set(files);

  return {
    kind: INDEX_CHANGE_KIND.delta,
    parse: files,
    fileIds: [...alive],
    plan: {
      files: unique(files),
      ...(resolveAll
        ? { resolve: [...alive].filter((id) => !fileSet.has(id)).sort() }
        : {}),
      edges: resolveAll ? [...alive].sort() : [],
      exports: resolveAll ? [...alive].sort() : [],
      blame: unique(blame),
      stamps: unique(stamps.filter((id) => !fileSet.has(id))),
    },
  };
}
