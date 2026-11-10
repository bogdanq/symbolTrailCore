/** Разбор условий и выбор источника семантического поиска. */
import { asIndex } from "../../load";
import { splitSemanticQuery } from "../../parse-query";
import type {
  QuerySource,
  ResolvePointsQuery,
  SearchEnvelope,
} from "../../types";
import { emptyHits } from "../shared";
import { langToFilePattern } from "./collect";
import { resolveSemanticMaps } from "./semantic/maps";
import { resolveSemanticSql } from "./semantic/sql";
import type { SemanticSelection } from "./semantic/model";

export async function resolveSemanticQuery(
  src: QuerySource,
  q: ResolvePointsQuery,
  raw: string,
): Promise<SearchEnvelope> {
  const index = asIndex(src);
  const parts = splitSemanticQuery(raw);

  if (!parts.phrase) return emptyHits("no-semantic");

  const selection: SemanticSelection = {
    phrase: parts.phrase,
    repo: q.repo ?? parts.repo,
    langPattern: langToFilePattern(parts.lang),
    filePattern: q.file ?? parts.file,
  };

  if (index.dbPath) {
    return resolveSemanticSql(
      index,
      q,
      selection,
    );
  }

  return resolveSemanticMaps(
    src,
    index,
    q,
    selection,
  );
}
