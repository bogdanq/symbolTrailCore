import { logEvent } from "../../../../cli/log.ts";
import { resolutionChanged } from "../../../file-graph/watch.ts";
import { listGitPaths } from "../../../git/git-changes.ts";
import { blameChanges } from "./blame.ts";
import { fileProbe, listDiskPaths } from "./files.ts";
import { fileInventory, withChangedStamps } from "./inventory.ts";
import {
  INDEX_CHANGE_KIND,
  type ChangeSelection,
  type IndexChange,
} from "./model.ts";
import { planIndexChange } from "./plan.ts";

export function selectSnapshotChange(options: ChangeSelection): IndexChange {
  const { root, extensions, prev, storedBlame, collectBlame } = options;

  if (!prev) return { kind: INDEX_CHANGE_KIND.walk };

  const resolveAll = resolutionChanged(
    root,
    prev.configuration,
    options.alias,
    options.sourceRoot,
    options.exposes,
    options.federationName,
  );

  const listed = prev.headSha
    ? listGitPaths(
        root,
        prev.headSha,
        extensions,
      )
    : listDiskPaths(root, extensions);

  if (!listed.ok) {
    logEvent("full walk", { reason: listed.reason });

    return resolveAll || listed.reason === "git diff failed"
      ? { kind: INDEX_CHANGE_KIND.walk, parseAll: true }
      : { kind: INDEX_CHANGE_KIND.walk };
  }

  const { list } = listed;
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
