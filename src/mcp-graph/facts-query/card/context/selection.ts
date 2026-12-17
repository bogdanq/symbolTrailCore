/** Одна модель отношений объявления для обоих направлений и всех страниц. */
import type { FactPoint, FactSite, QuerySource } from "../../../types.ts";
import { placeIdentity } from "../shared/continuation.ts";
import { asIndex } from "../../../load.ts";
import { isDirectCall } from "../../graph/metric.ts";
import { graphForRow, isTestFile } from "../../shared.ts";
import { repoFileKey } from "../shared/repo.ts";
import type { ContextModel } from "./model.ts";

export const fileRank = {
  productionCall: 0,
  productionUse: 1,
  test: 2,
} as const;

type FileUsage = {
  rank: (typeof fileRank)[keyof typeof fileRank];
  calls: number;
};

export function contextFileUsage(
  src: QuerySource,
  confirmed: readonly FactSite[],
  possible: readonly FactSite[] = [],
): Map<string, FileUsage> {
  const index = asIndex(src);
  const files = new Map<string, FileUsage>();

  for (const [sites, countCalls] of [
    [confirmed, true],
    [possible, false],
  ] as const) {
    for (const site of sites) {
      const key = repoFileKey(site);
      let file = files.get(key);

      if (!file) {
        const test = isTestFile(graphForRow(index, site), site.file);

        file = {
          rank: test ? fileRank.test : fileRank.productionUse,
          calls: 0,
        };

        files.set(key, file);
      }

      if (countCalls && isDirectCall(site) && file.rank !== fileRank.test) {
        file.rank = fileRank.productionCall;
        file.calls += 1;
      }
    }
  }

  return files;
}

export function byFileRank(
  files: ReadonlyMap<string, FileUsage>,
  site: { file: string; repo?: string },
): number {
  return files.get(repoFileKey(site))?.rank ?? fileRank.productionUse;
}

export type ContextSite = FactSite & {
  contextDirection:
    "incoming" | "possible" | "outgoing" | "both" | "possible-outgoing";
};

const targetRank = {
  local: 0,
  external: 1,
  candidate: 2,
  unresolved: 3,
} as const;

function outgoingRank(site: FactSite, of: FactPoint): number {
  if (site.origin?.symbol) {
    const sameFile =
      site.origin.file === of.file &&
      (site.origin.repo ?? site.repo) === of.repo;

    return sameFile ? targetRank.local : targetRank.external;
  }

  return site.targetCandidates || site.binding
    ? targetRank.candidate
    : targetRank.unresolved;
}

function relationPlaces(
  incoming: readonly FactSite[],
  outgoing: readonly FactSite[],
  possible: readonly FactSite[],
): ContextSite[] {
  const outgoingKeys = new Set(outgoing.map(placeIdentity));
  const sharedKeys = new Set<string>();
  const possibleKeys = new Set(possible.map(placeIdentity));

  const consumers = incoming.map((site): ContextSite => {
    const key = placeIdentity(site);

    if (!outgoingKeys.has(key))
      return { ...site, contextDirection: "incoming" };

    sharedKeys.add(key);

    return { ...site, contextDirection: "both" };
  });

  const dependencies = outgoing.filter(
    (site) => !sharedKeys.has(placeIdentity(site)),
  );

  const rows: ContextSite[] = [];

  for (
    let index = 0;
    index < Math.max(consumers.length, dependencies.length);
    index++
  ) {
    const consumer = consumers[index];
    const dependency = dependencies[index];

    if (consumer) rows.push(consumer);

    if (dependency)
      rows.push({
        ...dependency,
        contextDirection: possibleKeys.has(placeIdentity(dependency))
          ? "possible-outgoing"
          : "outgoing",
      });
  }

  for (const site of possible) {
    if (outgoingKeys.has(placeIdentity(site))) continue;

    rows.push({ ...site, contextDirection: "possible" });
  }

  return rows;
}

export function contextRelations({
  of,
  sites,
  calls,
  possible,
}: Pick<ContextModel, "of" | "sites" | "calls" | "possible">): ContextSite[] {
  const outgoing = [...calls].sort(
    (left, right) => outgoingRank(left, of) - outgoingRank(right, of),
  );

  return relationPlaces(
    sites,
    outgoing,
    possible,
  );
}

export function showsIncoming(site: ContextSite): boolean {
  return site.contextDirection !== "outgoing";
}

export function showsOutgoing(site: ContextSite): boolean {
  return (
    site.contextDirection === "outgoing" ||
    site.contextDirection === "both" ||
    site.contextDirection === "possible-outgoing"
  );
}

export function isPossible(site: ContextSite): boolean {
  return (
    site.contextDirection === "possible" ||
    site.contextDirection === "possible-outgoing"
  );
}
