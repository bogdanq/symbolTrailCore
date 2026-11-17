import type { FactsMap } from "../../fact-graph/model/types.ts";
import { resolutionInputs } from "../../file-graph/watch.ts";
import { buildChunkMap } from "../../chunk/build-chunks.ts";
import type { Node } from "../../file-graph/types.ts";
import type { RootInput } from "../../file-graph/repo/repo-index.ts";
import type { IndexDb } from "../../../sqlite/store.ts";
import { issueTemplateFor } from "../storage/index-meta-write.ts";
import { buildFactsForPlan } from "./persist-facts.ts";
import { startGitWork } from "./persist-git.ts";
import type { ChangeSet } from "./persist-plan.ts";
import type { PersistOptions, PipelineResult } from "./persist-types.ts";
import { releasePreparedSyntax } from "./persist-syntax.ts";

/**
 * Между compute и commit эту базу никто не пишет.
 * Читает seed фактов (`readFactsMap`) и не вызывает `writeRepo`.
 * Единственная запись корня — `commitToDb`.
 */
export async function executePipeline(
  db: IndexDb,
  repoName: string,
  rootPath: string,
  fileMap: Record<string, Node>,
  durablePrev: unknown,
  root: RootInput,
  change: ChangeSet,
  factsOverride?: FactsMap,
  options?: PersistOptions,
): Promise<PipelineResult> {
  const { prev, plan } = change;
  const context = options?.context ?? {};

  if (options?.syntax) context.parsed = new Map(Object.entries(options.syntax));

  const configuration =
    options?.configuration ??
    resolutionInputs(
      rootPath,
      root.alias,
      root.sourceRoot,
      root.exposes,
      root.federationName,
    );

  const finishGit = await startGitWork(
    rootPath,
    fileMap,
    plan == null ? undefined : plan.blame,
    root.issue ?? issueTemplateFor(durablePrev, root.path),
    options,
  );

  const factsMap = buildFactsForPlan(
    db,
    repoName,
    fileMap,
    plan,
    prev,
    factsOverride,
    options?.preparsed,
    options?.onTypes,
    context,
  );

  const encodedSyntax = releasePreparedSyntax(
    fileMap,
    plan,
    options,
    context,
  );

  const { gitMap, issueMap } = await finishGit(factsMap);
  const chunkFiles = plan ? pickFiles(fileMap, plan.files) : fileMap;

  const chunkMap = await buildChunkMap({
    fileMap: chunkFiles,
    factsMap,
    embed: false,
    ...(options?.readSource ? { readSource: options.readSource } : {}),
  });

  return {
    configuration,
    factsMap,
    gitMap,
    issueMap,
    chunkMap,
    source: options?.source,
    ...(encodedSyntax
      ? { encodedSyntax }
      : { syntax: Object.fromEntries(context.parsed ?? []) }),
  };
}

function pickFiles(
  fileMap: Record<string, Node>,
  ids: readonly string[],
): Record<string, Node> {
  const out: Record<string, Node> = {};

  for (const id of ids) {
    const node = fileMap[id];

    if (node) out[id] = node;
  }

  return out;
}
