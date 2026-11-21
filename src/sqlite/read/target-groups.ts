import { StorageValidationError } from "../errors";

export function targetKey(repo: string, symbol: string): string {
  return JSON.stringify([repo, symbol]);
}

export function requireTargetGroup<T>(
  groups: ReadonlyMap<string, T>,
  repo: string,
  symbol: string | null,
): T {
  const group =
    symbol === null ? undefined : groups.get(targetKey(repo, symbol));

  if (group === undefined) {
    throw new StorageValidationError(
      `Unexpected SQL target: ${repo}/${symbol}`,
    );
  }

  return group;
}
