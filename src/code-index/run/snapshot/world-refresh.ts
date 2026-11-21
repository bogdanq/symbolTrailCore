/** Восстановление мира из синтаксического кэша и план разрешения его изменений. */
import type { FactsMap } from "../../fact-graph/model/types.ts";
import type { BuildFactsMapsOptions } from "../../fact-graph/builder/prepare.ts";
import { libCards } from "../../fact-graph/libraries/cards.ts";
import type { LanguagePack } from "../../lang/index.ts";
import {
  wireSnapshots,
  type RootSnapshot,
} from "../../file-graph/repo/repo-index.ts";
import { invalidateWorld } from "./world-dependents.ts";
import { trackWorldTypes, type WorldTypesListener } from "./world-progress.ts";
import type { SnapshotWork } from "./work.ts";
import type { IndexDb, RepoWritePlan } from "../../../sqlite/store.ts";
import { restoreWorldSyntax } from "./world-syntax.ts";
import { selectWorld } from "./world-selection.ts";

type WorldRefresh = {
  snapshots: RootSnapshot[];
  options: BuildFactsMapsOptions;
  apply: (facts: Record<string, FactsMap>) => void;
};

/** Родитель расширяет локальные конусы через границы репо до публикации. */
export function prepareWorldRefresh(
  works: SnapshotWork[],
  packs: LanguagePack[],
  db: IndexDb,
  onTypes?: WorldTypesListener,
): WorldRefresh | undefined {
  if (works.every((work) => work.quiet)) return;

  const plans: Record<string, RepoWritePlan | null> = {};
  const quiet: Record<string, boolean> = {};
  const syntax: Record<string, ReturnType<typeof restoreWorldSyntax>> = {};

  for (const work of works) {
    plans[work.name] = work.plan;
    quiet[work.name] = work.quiet;
    syntax[work.name] = restoreWorldSyntax(work, db);
  }

  wireSnapshots(
    works,
    packs,
    syntax,
  );

  invalidateWorld(
    db,
    works,
    plans,
    quiet,
  );

  const selection = selectWorld(
    works,
    plans,
    quiet,
    db,
  );

  return {
    snapshots: selection.selectedSnapshots,
    options: {
      seedFacts: selection.seedFacts,
      resolveOnly: selection.resolveOnly,
      onTypes: trackWorldTypes(works, onTypes),
    },
    apply: (facts) =>
      applyWorldFacts(
        works,
        facts,
        { plans, quiet, needed: selection.needed },
      ),
  };
}

type WorldState = {
  plans: Record<string, RepoWritePlan | null>;
  quiet: Record<string, boolean>;
  needed: ReadonlySet<string>;
};

function applyWorldFacts(
  works: SnapshotWork[],
  facts: Record<string, FactsMap>,
  state: WorldState,
): void {
  const { plans, quiet, needed } = state;

  for (const work of works) {
    work.plan = plans[work.name] ?? null;
    work.quiet = quiet[work.name] === true;

    if (needed.has(work.name)) {
      work.factsMap = facts[work.name] ?? {};
      const libs = libCards(work.factsMap);

      if (libs.length > 0) work.libs = libs;

      else delete work.libs;
    }
  }
}
