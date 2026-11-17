/** Delta сохраняет порядок parse → graph → facts → публикация снимка. */
import type { Node, RawImport } from "../../file-graph/types.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import { buildFactsMap } from "../../fact-graph/builder/build.ts";
import { optionalLibs } from "../../fact-graph/libraries/cards.ts";
import { readPkgName } from "../../file-graph/repo/repo-index.ts";
import type { createJavascriptPack, ExportDraft } from "../../lang/index.ts";
import type { GitIssueMaps } from "../../git/build-git.ts";
import type { ParsedFile } from "../parse/parse-pool.ts";
import type { IndexDelta } from "./changes.ts";
import { preparsedOf, type SnapshotInput, type SnapshotWork } from "./work.ts";
import { prepareDeltaInput } from "./delta-input.ts";
import { startBlame, finishBlame } from "./delta-blame.ts";

export async function buildDelta(
  input: SnapshotInput,
  pack: ReturnType<typeof createJavascriptPack>,
  change: IndexDelta,
): Promise<SnapshotWork> {
  const { fileMap, parsed, context, parseMs, seed } = await prepareDeltaInput(
    input,
    pack,
    change,
  );

  const resolveIds = new Set([
    ...change.plan.files,
    ...(change.plan.resolve ?? []),
  ]);

  const blame = startBlame(
    input,
    fileMap,
    change,
  );

  let tscMs = 0;
  let tscStart = 0;

  const factsMap = buildFactsMap(fileMap, {
    context,
    preparsed: preparsedOf(parsed),
    deferTypes: input.deferTypes,
    extractOnly: resolveIds,
    seedFacts: seed,
    onTypes: (phase) => {
      if (phase === "start") tscStart = performance.now();

      else tscMs = performance.now() - tscStart;

      input.onTypes?.(phase);
    },
  });

  const { git, blameMs } = await finishBlame(
    input,
    fileMap,
    factsMap,
    blame,
  );

  return deltaWork(
    input,
    change,
    {
      fileMap,
      parsed,
      factsMap,
      git,
      phases: { parseMs, tscMs, blameMs },
    },
  );
}

type DeltaResult = {
  fileMap: Record<string, Node>;
  parsed: Map<string, ParsedFile>;
  factsMap: FactsMap;
  git: GitIssueMaps;
  phases: SnapshotWork["phases"];
};

function deltaWork(
  input: SnapshotInput,
  change: IndexDelta,
  result: DeltaResult,
): SnapshotWork {
  const { fileMap, parsed, factsMap, git, phases } = result;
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
    factsMap,
    ...optionalLibs(factsMap),
    syntax: Object.fromEntries(parsed),
    imports,
    drafts,
    git,
    phases,
    plan: change.plan,
    quiet: false,
  };
}
