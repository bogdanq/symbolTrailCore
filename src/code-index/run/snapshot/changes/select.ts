import { logEvent } from "../../../../cli/log.ts";
import { resolutionChanged } from "../../../file-graph/watch.ts";
import { listGitPaths } from "../../../git/git-changes.ts";
import type { IndexExclusions } from "../../../file-graph/index-path.ts";
import { blameChanges } from "./blame.ts";
import { fileProbe, listDiskPaths } from "./files.ts";
import { fileInventory, withChangedStamps } from "./inventory.ts";
import {
  INDEX_CHANGE_KIND,
  type ChangeSelection,
  type IndexChange,
  type ListedPaths,
} from "./model.ts";
import { planIndexChange } from "./plan.ts";

function excludeGitPaths(
  list: ListedPaths,
  exclusions: IndexExclusions,
): ListedPaths {
  const keep = (id: string) => !exclusions.matchesFile(id);

  const present = new Set<string>();

  for (const id of list.present) {
    if (keep(id)) present.add(id);
  }

  return {
    head: list.head,
    touch: list.touch.filter(keep),
    gone: list.gone.filter(keep),
    commitDiff: list.commitDiff.filter(keep),
    present,
  };
}

export function selectIndexChange({
  root,
  extensions,
  prev,
  storedBlame,
  collectBlame = true,
  exclusions,
  resolution,
}: ChangeSelection): IndexChange {
  if (!prev) return { kind: INDEX_CHANGE_KIND.walk };

  const resolveAll = resolutionChanged(
    root,
    prev.configuration,
    resolution?.alias,
    resolution?.sourceRoot,
    resolution?.exposes,
    resolution?.federationName,
  );

  const listed = prev.headSha
    ? listGitPaths(
        root,
        prev.headSha,
        extensions,
      )
    : listDiskPaths(
        root,
        extensions,
        exclusions,
      );

  if (!listed.ok) {
    logEvent("full walk", { reason: listed.reason });

    return resolveAll || listed.reason === "git diff failed"
      ? { kind: INDEX_CHANGE_KIND.walk, parseAll: true }
      : { kind: INDEX_CHANGE_KIND.walk };
  }

  const list =
    prev.headSha && exclusions
      ? excludeGitPaths(listed.list, exclusions)
      : listed.list;

  const inventory = fileInventory(prev, list);

  const blame = blameChanges(
    { root, list, stored: storedBlame, collect: collectBlame },
    inventory.alive,
    inventory.gone,
  );

  const probe = fileProbe(root);

  return planIndexChange(
    {
      prev,
      list,
      inventory: withChangedStamps(
        inventory,
        prev,
        probe,
      ),
      blame,
      resolveAll,
    },
    probe,
  );
}
