/** Полный поисковый набор: нормализация и ранжирование до выбора страницы. */
import type { QuerySource, SearchHit } from "../../../types.ts";
import { resolvePointsQuery } from "../../search/index.ts";
import { orderedPlaces } from "../shared/continuation.ts";
import { liftAnonymousHits } from "./noise.ts";
import { rankByImpact } from "./rank.ts";

export type FindArgs = {
  name?: string;
  q?: string;
  issue?: string;
  sha?: string;
  file?: string;
  line?: number;
  column?: number;
  repo?: string;
  raw?: boolean;
  more?: string;
};

type FindOptions = {
  snippets: boolean;
  annotated: boolean;
  atLine: boolean;
  noise: boolean;
  byName: boolean;
};

export type FindModel = {
  raw: SearchHit[];
  hits: SearchHit[];
  liftedFiles: ReadonlySet<string>;
  options: FindOptions;
};

function findOptions(args: FindArgs): FindOptions {
  const text = `${args.q ?? ""} ${args.issue ?? ""}`.toLowerCase();

  const snippets =
    Boolean(args.issue) ||
    ["todo", "deprecated", "issue"].some((word) => text.includes(word));

  return {
    snippets,
    annotated: Boolean(args.issue || args.sha || snippets),
    atLine: args.file != null && args.line != null,
    noise: Boolean(args.issue || args.sha || text.includes("todo")),
    byName: Boolean(args.name?.trim() && !args.q && !args.issue && !args.sha),
  };
}

function declarationsFirst(hits: SearchHit[]): SearchHit[] {
  const declarations: SearchHit[] = [];
  const other: SearchHit[] = [];

  for (const hit of hits) {
    if (hit.role === "decl") declarations.push(hit);

    else other.push(hit);
  }

  return declarations.concat(other);
}

export async function loadFind(
  src: QuerySource,
  args: FindArgs,
): Promise<FindModel | { error: string }> {
  const full = await resolvePointsQuery(src, {
    name: args.name,
    q: args.q,
    issue: args.issue,
    sha: args.sha,
    file: args.file,
    line: args.line,
    column: args.column,
    repo: args.repo,
    limit: Number.MAX_SAFE_INTEGER,
  });

  if (!full.hits.length) {
    if (full.error) return { error: full.error };

    if (full.why) return { error: full.why.reason };
  }

  const options = findOptions(args);
  const raw = options.byName ? orderedPlaces(full.hits) : full.hits;

  const grouped =
    options.noise && !args.raw
      ? liftAnonymousHits(
          src,
          raw,
          [args.issue ?? "", "todo", "deprecated"],
        )
      : { hits: raw, liftedFiles: new Set<string>() };

  const ranked = rankByImpact(
    src,
    grouped.hits,
    args.repo,
  );

  const hits = options.byName ? declarationsFirst(ranked) : ranked;

  return { raw, hits, liftedFiles: grouped.liftedFiles, options };
}
