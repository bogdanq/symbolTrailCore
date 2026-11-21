/** Преобразование результатов стадий в строки публикации и отчёта. */
import * as path from "node:path";
import type { RootSnapshot } from "../../file-graph/repo/repo-index.ts";
import { emptyGitIssueMaps, finishGitMap } from "../../git/build-git.ts";
import { issueTemplateFor } from "../storage/index-meta-write.ts";
import type { PhaseDurations } from "../storage/index-progress.ts";
import type { PreparedIndex } from "./input.ts";
import type { StageResults } from "./stages/types.ts";
import type { WriteItem } from "./write-loop.ts";
import { bindLibCards, libCards } from "../../fact-graph/libraries/cards.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";

/** Для истории нужны прежние объявления; writer меняет факты только по плану. */
function publicationFacts(results: StageResults, name: string): FactsMap {
  const resolved = results.resolved.factsByRepo[name] ?? {};
  const declarations = results.resolved.contextDeclarations?.[name];

  if (!declarations) return resolved;

  const factsMap = { ...declarations, ...resolved };
  bindLibCards(factsMap, libCards(resolved));

  return factsMap;
}

export function publicationItem(
  snapshot: RootSnapshot,
  results: StageResults,
  input: PreparedIndex,
): WriteItem {
  const { index } = results.parsed;

  const root = input.rootsByPath.get(path.resolve(snapshot.path)) ?? {
    path: snapshot.path,
    name: snapshot.name,
  };

  const issue = root.issue ?? issueTemplateFor(input.durablePrev, root.path);
  const factsMap = publicationFacts(results, snapshot.name);
  const collected = results.git.collected.get(snapshot.name);
  const quiet = index.quiet[snapshot.name] === true;

  const git = quiet
    ? emptyGitIssueMaps(issue)
    : finishGitMap(
        snapshot.fileMap,
        factsMap,
        collected ?? { blame: {}, commits: {}, blameIds: [] },
        issue,
      );

  return {
    name: snapshot.name,
    path: snapshot.path,
    configuration: snapshot.configuration,
    ...(snapshot.pkg ? { pkg: snapshot.pkg } : {}),
    root,
    context: snapshot.context,
    fileMap: snapshot.fileMap,
    factsMap,
    quiet,
    plan: index.plans[snapshot.name] ?? null,
    git,
  };
}

export function publicationPhases(
  results: StageResults,
): { name: string; phases: PhaseDurations }[] {
  const { parsed, git, resolved } = results;

  return parsed.index.snapshots.map((snapshot) => ({
    name: snapshot.name,
    phases: {
      parseMs: parsed.milliseconds.get(snapshot.name) ?? 0,
      blameMs: git.milliseconds.get(snapshot.name) ?? 0,
      tscMs: resolved.milliseconds.get(snapshot.name) ?? 0,
      resolveFiles: resolved.resolveFileCounts[snapshot.name] ?? 0,
    },
  }));
}
