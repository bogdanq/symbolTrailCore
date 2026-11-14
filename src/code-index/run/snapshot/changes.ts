/** Совместимый вход выбора стратегии; чтение состояния отделено от построения плана. */
import type { StoredRepoState } from "../../../sqlite/store.ts";
import type { IndexChange } from "./changes/model.ts";
import { selectSnapshotChange } from "./changes/select.ts";

export type {
  IndexWalk,
  IndexDelta,
  IndexQuiet,
  IndexChange,
} from "./changes/model.ts";

export { skeletonMap } from "./skeleton.ts";

export function selectIndexChange(
  root: string,
  extensions: readonly string[],
  prev: StoredRepoState | undefined,
  storedBlame: readonly { file: string; sha: string }[] | undefined,
  alias?: string,
  sourceRoot?: string,
  exposes?: Record<string, string>,
  federationName?: string,
  collectBlame = true,
): IndexChange {
  return selectSnapshotChange({
    root,
    extensions,
    prev,
    storedBlame,
    alias,
    sourceRoot,
    exposes,
    federationName,
    collectBlame,
  });
}
