/** Файловый селектор сужает уже разрешённый набор; курсор продолжает его остаток. */
import type { QuerySource } from "../../../types.ts";
import { cardMore, limitOf } from "../shared/index.ts";
import { selectCardPage } from "../shared/continuation.ts";
import type { DeadArgs } from "./model.ts";

export function loadDeadPage<T extends { file: string }>(
  src: QuerySource,
  args: DeadArgs,
  rows: readonly T[],
) {
  const scope = cardMore(args.more);

  const selected = scope.key
    ? rows.filter((row) => row.file === scope.key)
    : rows;

  return selectCardPage(
    src,
    "dead",
    args,
    selected,
    scope.all || scope.key != null ? Infinity : limitOf(src, "DEAD_LIST"),
    scope.key,
  );
}
