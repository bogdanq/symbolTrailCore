/** SCIP-диапазоны не выбирают произвольную декларацию среди нескольких целей. */
import type { Fact, FactsMap } from "../model/types.ts";
import { needsOrigin } from "../resolution/holes.ts";
import { stampHit } from "../resolution/origin.ts";
import {
  indexedTargetKey,
  stampTargetCandidates,
} from "../resolution/target-candidates.ts";
import type { ScipUse } from "./occurrences.ts";

type Ranges = Map<number, ScipUse>;
type UsesByFile = Map<string, Map<string, Ranges>>;

const OBJECT_LINE_WINDOW = 5;

function indexUses(uses: readonly ScipUse[]): UsesByFile {
  const byFile: UsesByFile = new Map();

  for (const use of uses) {
    const names = byFile.get(use.file) ?? new Map<string, Ranges>();
    const ranges = names.get(use.name) ?? new Map<number, ScipUse>();
    const previous = ranges.get(use.start);

    if (previous) {
      previous.targets.push(...use.targets);
      previous.complete &&= use.complete;
    }

    else ranges.set(use.start, { ...use, targets: [...use.targets] });

    names.set(use.name, ranges);
    byFile.set(use.file, names);
  }

  return byFile;
}

function selectUse(fact: Fact, ranges: Ranges): ScipUse | undefined {
  if (fact.name_start != null) return ranges.get(fact.name_start);

  const exact: ScipUse[] = [];
  const nearby: ScipUse[] = [];

  for (const use of ranges.values()) {
    if (use.line === fact.line) exact.push(use);

    else if (
      fact.object &&
      use.line > fact.line &&
      use.line <= fact.line + OBJECT_LINE_WINDOW
    )
      nearby.push(use);
  }

  const matches = exact.length ? exact : nearby;

  return matches.length === 1 ? matches[0] : undefined;
}

function stampUse(fact: Fact, use: ScipUse, file: string): void {
  const targets = [
    ...new Map(
      use.targets.map((target) => [indexedTargetKey(target), target]),
    ).values(),
  ];

  if (!targets.length) return;

  const only = targets.length === 1 ? targets[0] : undefined;

  if (only && use.complete) {
    const { kind: _kind, ...hit } = only;

    stampHit(
      fact,
      hit,
      file,
      "scip",
    );

    return;
  }

  stampTargetCandidates(fact, {
    reason: "scip",
    complete: use.complete,
    targets: targets.map((target) => ({ ...target })),
  });
}

export function applyScipUses(
  factsMap: FactsMap,
  uses: readonly ScipUse[],
  ids?: ReadonlySet<string>,
): void {
  const byFile = indexUses(uses);

  for (const file of ids ?? Object.keys(factsMap)) {
    for (const fact of factsMap[file]?.facts ?? []) {
      if (!needsOrigin(fact) || fact.referenceKind === "property-key") continue;

      const ranges = byFile.get(file)?.get(fact.name);
      const use = ranges && selectUse(fact, ranges);

      if (!use || (fact.name_end != null && use.end !== fact.name_end))
        continue;

      stampUse(
        fact,
        use,
        file,
      );
    }
  }
}
