import type { LanguagePack } from "../../lang/types.ts";
import type { RootSnapshot } from "./model.ts";
import { exportKey } from "./pkg-exports.ts";
import {
  sourceCandidates,
  sourceModulesOf,
  type SourceModule,
} from "./source-modules.ts";

type PrefixTarget = {
  snapshot: RootSnapshot;
  prefix: string;
  order: number;
  isPackage: boolean;
};

type PrefixIndex = {
  automatic: Map<string, PrefixTarget[]>;
  explicit: Map<string, RootSnapshot>;
};

function* sourcePrefixes(source: string): Iterable<string> {
  for (
    let end = source.length;
    end >= 0;
    end = source.lastIndexOf("/", end - 1)
  ) {
    yield source.slice(0, end);

    if (end === 0) break;
  }
}

function indexPrefixes(
  snapshots: RootSnapshot[],
  modules: ReadonlyMap<string, SourceModule>,
): PrefixIndex {
  const automatic = new Map<string, PrefixTarget[]>();
  const explicit = new Map<string, RootSnapshot>();

  for (const [order, snapshot] of snapshots.entries()) {
    if (snapshot.alias) {
      explicit.set(snapshot.alias, snapshot);

      continue;
    }

    const prefixes = snapshot.pkg ? [snapshot.pkg] : [];
    const federation = modules.get(snapshot.name)?.federation;

    if (federation && !prefixes.includes(federation.name))
      prefixes.push(federation.name);

    if (snapshot.name !== snapshot.pkg) prefixes.push(snapshot.name);

    for (const prefix of prefixes) {
      const targets = automatic.get(prefix) ?? [];

      targets.push({
        snapshot,
        prefix,
        order,
        isPackage: prefix === snapshot.pkg,
      });

      automatic.set(prefix, targets);
    }
  }

  return { automatic, explicit };
}

function explicitCandidates(
  source: string,
  index: PrefixIndex,
  modules: ReadonlyMap<string, SourceModule>,
): string[] | undefined {
  for (const prefix of sourcePrefixes(source)) {
    const snapshot = index.explicit.get(prefix);
    const module = snapshot ? modules.get(snapshot.name) : undefined;

    if (!snapshot || !module) continue;

    const key = exportKey(prefix, source);

    return key ? sourceCandidates(module, key) : [];
  }

  return undefined;
}

function automaticCandidates(
  source: string,
  index: PrefixIndex,
  modules: ReadonlyMap<string, SourceModule>,
): string[] {
  const matches: PrefixTarget[] = [];

  for (const prefix of sourcePrefixes(source)) {
    matches.push(...(index.automatic.get(prefix) ?? []));
  }

  matches.sort(
    (a, b) => a.order - b.order || Number(b.isPackage) - Number(a.isPackage),
  );

  const candidates: string[] = [];
  const seen = new Set<RootSnapshot>();

  for (const match of matches) {
    if (seen.has(match.snapshot)) continue;

    seen.add(match.snapshot);
    const module = modules.get(match.snapshot.name);
    const key = exportKey(match.prefix, source);

    if (module && key)
      candidates.push(
        ...sourceCandidates(
          module,
          key,
          match.isPackage,
        ),
      );
  }

  return candidates;
}

/** Явный alias приоритетен; порядок снимков и package-префиксов сохраняется. */
export function wrapExtraResolve(
  pack: LanguagePack,
  snapshots: RootSnapshot[],
  modules = sourceModulesOf(snapshots),
): (importerDir: string, source: string, importerFile?: string) => string[] {
  const index = indexPrefixes(snapshots, modules);

  const base =
    pack.extraResolve ?? ((_directory: string, _source: string) => []);

  return (importerDir, source, importerFile) => {
    const fromPack = base(
      importerDir,
      source,
      importerFile,
    );

    const candidates =
      explicitCandidates(
        source,
        index,
        modules,
      ) ??
      automaticCandidates(
        source,
        index,
        modules,
      );

    return [...fromPack, ...candidates];
  };
}
