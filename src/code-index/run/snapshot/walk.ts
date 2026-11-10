/** Полный обход и сборка снимка; инкрементальные стратегии выбирает run.ts. */
import * as path from "path";
import { buildFactsMap } from "../../fact-graph/builder/build.ts";
import { optionalLibs } from "../../fact-graph/libraries/cards.ts";
import { buildFileGraph } from "../../file-graph/build.ts";
import { getAllFiles } from "../../file-graph/get-all-files.ts";
import { createFileMap, createRelativePath } from "../../file-graph/nodes.ts";
import { readPkgName } from "../../file-graph/repo/repo-index.ts";
import type { Node, RawImport } from "../../file-graph/types.ts";
import type { FactsMap } from "../../fact-graph/model/types.ts";
import {
  collectBlame,
  repoIsGit,
  type GitIssueMaps,
} from "../../git/build-git.ts";
import { blameDirtyIds } from "../../git/git-dirty.ts";
import type { createJavascriptPack, ExportDraft } from "../../lang/index.ts";
import { parseFiles, type ParsedFile } from "../parse/parse-pool.ts";
import {
  openIndexRead,
  planRepoWrite,
  type RepoMaps,
} from "../../../sqlite/store.ts";
import type { IndexWalk } from "./changes.ts";
import { invalidateDependents } from "./dependents.ts";
import { finishSnapshotGit, startRestBlame, trackSpan } from "./git.ts";
import { readSeedFacts, type SnapshotStored } from "./stored.ts";
import {
  filesOf,
  preparsedOf,
  type SnapshotInput,
  type SnapshotWork,
} from "./work.ts";

function planMaps(fileMap: Record<string, Node>): RepoMaps {
  return {
    fileMap,
    factsMap: {},
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}

/** Git читает только объявления; сырой кэш остаётся неизменным для прохода родителя. */
function declarationsOf(parsed: ReadonlyMap<string, ParsedFile>): FactsMap {
  const facts: FactsMap = {};

  for (const [id, row] of parsed) {
    const declarations = row.facts.filter((fact) => fact.role === "decl");

    if (declarations.length > 0) facts[id] = { facts: declarations };
  }

  return facts;
}

export async function buildWalk(
  input: SnapshotInput,
  pack: ReturnType<typeof createJavascriptPack>,
  change: IndexWalk,
  stored?: SnapshotStored,
): Promise<SnapshotWork> {
  const nodes = createRelativePath(
    getAllFiles(input.path, pack.extensions),
    input.path,
  );

  const head = stored?.prev.headSha;
  const gitRepo = await repoIsGit(input.path);
  const skeleton = createFileMap(nodes);

  const blameDirty =
    stored && head && gitRepo
      ? await blameDirtyIds(
          input.path,
          head,
          skeleton,
          stored.storedBlame,
        )
      : undefined;

  const incremental = blameDirty != null;
  const earlyIds = Array.isArray(blameDirty) ? blameDirty : [];
  let blameDone = 0;
  let earlyBlameMs = 0;

  const blameEarly = incremental
    ? trackSpan(
        collectBlame(
          input.path,
          filesOf(skeleton, earlyIds),
          () => {
            blameDone += 1;
            input.onBlame?.(blameDone, Math.max(earlyIds.length, blameDone));
          },
        ),
        (ms) => {
          earlyBlameMs = ms;
        },
      )
    : undefined;

  const parseStart = performance.now();
  const initialParsed = await parseFiles(nodes, input.onParse);
  const parseMs = performance.now() - parseStart;

  const { fileMap, parsed } = buildFileGraph(
    input.path,
    pack,
    { parsed: initialParsed },
  );

  // Смена конфигов разрешения импортов требует пересчёта фактов даже при прежних хешах.
  let plan =
    stored && !change.parseAll
      ? planRepoWrite({
          prev: stored.prev,
          maps: planMaps(fileMap),
          ...(blameDirty != null ? { blameDirty } : {}),
        })
      : null;

  const full = plan == null || head == null || head === "";

  let partial =
    !full && blameEarly && plan
      ? await startRestBlame(
          input,
          fileMap,
          blameEarly,
          plan.blame,
        )
      : undefined;

  let blameMs = 0;

  if (partial) {
    blameMs += earlyBlameMs;

    partial = {
      ...partial,
      extra: trackSpan(partial.extra, (ms) => {
        blameMs += ms;
      }),
    };
  }

  if (plan && stored && input.dbPath) {
    const db = openIndexRead(path.resolve(input.dbPath));

    try {
      plan = invalidateDependents(
        db,
        input.name,
        stored.prev,
        Object.keys(fileMap),
        plan,
      );
    }

    finally {
      db.close();
    }
  }

  let tscMs = 0;
  let tscStart = 0;

  const extractIds =
    !full && plan ? [...plan.files, ...(plan.resolve ?? [])] : undefined;

  const seed =
    extractIds && input.dbPath
      ? readSeedFacts(
          input.dbPath,
          input.name,
          extractIds,
        )
      : undefined;

  const deferredFacts = input.deferFacts && input.deferTypes && plan === null;

  const factsMap = deferredFacts
    ? declarationsOf(parsed)
    : buildFactsMap(fileMap, {
        preparsed: preparsedOf(parsed),
        deferTypes: input.deferTypes,
        onTypes: (phase) => {
          if (phase === "start") tscStart = performance.now();

          else tscMs = performance.now() - tscStart;

          input.onTypes?.(phase);
        },
        ...(extractIds && seed
          ? {
              extractOnly: new Set(extractIds),
              seedFacts: seed,
            }
          : {}),
      });

  let git: GitIssueMaps;

  if (partial) {
    git = await finishSnapshotGit(
      input,
      fileMap,
      factsMap,
      gitRepo,
      partial,
    );
  }

  else {
    const blameStart = performance.now();

    git = await finishSnapshotGit(
      input,
      fileMap,
      factsMap,
      gitRepo,
      undefined,
    );

    blameMs = performance.now() - blameStart;
  }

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
    git,
    phases: { parseMs, tscMs, blameMs },
    plan,
    quiet: false,
  };
}
