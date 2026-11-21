import { optionalLibs } from "../../../fact-graph/libraries/cards.ts";
import { readPkgName } from "../../../file-graph/repo/pkg-exports.ts";
import type { RawImport } from "../../../file-graph/types.ts";
import type { GitIssueMaps } from "../../../git/build-git.ts";
import type { ExportDraft } from "../../../lang/javascript/export-draft.ts";
import type { RepoWritePlan } from "../../../../sqlite/store.ts";
import type { SnapshotInput, SnapshotWork } from "../work.ts";
import type { WalkFacts } from "./facts.ts";
import type { WalkGraph } from "./graph.ts";

export function walkResult(
  input: SnapshotInput,
  graph: WalkGraph,
  result: {
    facts: WalkFacts;
    git: GitIssueMaps;
    plan: RepoWritePlan | null;
    blameMs: number;
  },
): SnapshotWork {
  const { parsed, fileMap, parseMs } = graph;
  const { factsMap, deferredFacts, tscMs } = result.facts;
  const imports: Record<string, RawImport[]> = {};
  const drafts: Record<string, ExportDraft> = {};

  for (const [id, row] of parsed) {
    imports[id] = row.imports;
    drafts[id] = row.draft;
  }

  const pkg = readPkgName(input.path, input.alias);

  return {
    name: input.name,
    path: input.path,
    ...(input.alias ? { alias: input.alias } : {}),
    ...(input.sourceRoot ? { sourceRoot: input.sourceRoot } : {}),
    ...(input.exposes !== undefined ? { exposes: input.exposes } : {}),
    ...(input.federationName ? { federationName: input.federationName } : {}),
    ...(pkg ? { pkg } : {}),
    fileMap,
    factsMap: deferredFacts ? {} : factsMap,
    ...(deferredFacts ? {} : optionalLibs(factsMap)),
    syntax: Object.fromEntries(parsed),
    imports,
    drafts,
    git: result.git,
    phases: { parseMs, tscMs, blameMs: result.blameMs },
    plan: result.plan,
    quiet: false,
  };
}
