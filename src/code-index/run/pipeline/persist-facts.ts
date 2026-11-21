/** Подготовка синтаксиса и фактов для плана записи одного репозитория. */
import type { FactsMap } from "../../fact-graph/model/types.ts";
import {
  buildFactsMap,
  type PreparsedFile,
} from "../../fact-graph/builder/build.ts";
import type { Node } from "../../file-graph/types.ts";
import {
  readFactsMap,
  readParsedFiles,
  type IndexDb,
  type RepoWritePlan,
  type StoredRepoState,
} from "../../../sqlite/store.ts";
import type { FileGraphContext } from "../../file-graph/context.ts";
import { parseFilesSync, type ParsedFile } from "../parse/parse-pool.ts";

export function buildFactsForPlan(
  db: IndexDb,
  repoName: string,
  fileMap: Record<string, Node>,
  plan: RepoWritePlan | null,
  prev: StoredRepoState | undefined,
  factsOverride?: FactsMap,
  preparsed?: Map<string, PreparsedFile>,
  onTypes?: (phase: "start" | "end") => void,
  context: FileGraphContext = {},
): FactsMap {
  const cached = context.parsed;
  const changed = new Set(plan?.files);

  const syntax =
    cached ??
    (prev ? readParsedFiles(db, repoName) : new Map<string, ParsedFile>());

  const missing = Object.values(fileMap).filter(
    (file) =>
      !syntax.has(file.id) || (changed.has(file.id) && !cached?.has(file.id)),
  );

  for (const [id, row] of parseFilesSync(missing)) {
    syntax.set(id, row);
  }

  context.parsed = syntax;

  if (factsOverride) return factsOverride;

  const extractOnly =
    plan == null
      ? undefined
      : new Set([...plan.files, ...(plan.resolve ?? [])]);

  const seedFacts =
    prev && plan != null
      ? readFactsMap(
          db,
          repoName,
          { skipFiles: [...(extractOnly ?? [])] },
        )
      : undefined;

  return buildFactsMap(fileMap, {
    context,
    ...(seedFacts ? { seedFacts } : {}),
    ...(extractOnly ? { extractOnly } : {}),
    ...(preparsed ? { preparsed } : {}),
    ...(onTypes ? { onTypes } : {}),
  });
}
