import type { StoredRepoState } from "../../../../sqlite/store.ts";
import type { FileInventory, FileProbe, ListedPaths } from "./model.ts";

export function fileInventory(
  prev: StoredRepoState,
  list: ListedPaths,
): FileInventory {
  const gone = new Set(list.gone);
  const touch = new Set(list.touch);
  const parseMissing = new Set(prev.parseMissing ?? []);
  const alive = new Set<string>();

  for (const id of parseMissing) touch.add(id);

  for (const id of Object.keys(prev.files)) {
    if (list.present.has(id)) continue;

    gone.add(id);
    touch.delete(id);
  }

  for (const id of list.present) {
    if (!prev.files[id] && !gone.has(id)) touch.add(id);
  }

  for (const id of Object.keys(prev.files)) {
    if (!gone.has(id)) alive.add(id);
  }

  return { gone, touch, alive, parseMissing };
}

export function withChangedStamps(
  inventory: FileInventory,
  prev: StoredRepoState,
  probe: FileProbe,
): FileInventory {
  const touch = new Set(inventory.touch);

  for (const id of inventory.alive) {
    if (touch.has(id)) continue;

    const stored = prev.files[id];
    const stamp = probe.stamp(id);

    if (
      stamp &&
      stamp.size === stored?.size &&
      stamp.mtimeNs === stored.mtimeNs &&
      (stamp.contentHash === undefined ||
        stamp.contentHash === stored.contentHash)
    )
      continue;

    touch.add(id);
  }

  return { ...inventory, touch };
}
