/** Import-hit: репо импортёра (`in.repo`), не снимок цели, где лежит `in`. */
import { asIndex } from "../../load";
import { edgesBySpecifierName } from "../../store";
import { factSiteKey, type QuerySource, type SearchHit } from "../../types";
import { hitFromFact } from "../shared";

function unseenImportHit(
  file: string,
  line: number | undefined,
  name: string,
  repo: string | undefined,
  seen: Set<string>,
): SearchHit | undefined {
  const key = factSiteKey({
    file,
    line,
    role: "import",
    name,
    repo,
  });
  if (seen.has(key)) return undefined;
  seen.add(key);
  return hitFromFact(
    file,
    {
      line: line ?? 0,
      role: "import",
      name,
      symbol: `${file}///${name}/import`,
    },
    repo,
  );
}

function stampRepoOnHits(src: QuerySource): boolean {
  const index = asIndex(src);
  if ((index.meta.roots?.length ?? 0) >= 2) return true;
  return index.graphs.some((g) => g.repo != null);
}

export function searchImportHits(
  src: QuerySource,
  name: string,
  seen: Set<string>,
  opts?: {
    repo?: string;
    fileOk?: (file: string, repo?: string) => boolean;
  },
): SearchHit[] {
  const acceptFile = opts?.fileOk ?? (() => true);
  const multi = stampRepoOnHits(src);
  const hits: SearchHit[] = [];
  for (const edge of edgesBySpecifierName(src, name)) {
    const repo = multi ? edge.importerRepo || undefined : undefined;
    if (opts?.repo && (repo ?? edge.importerRepo) !== opts.repo) continue;
    if (!acceptFile(edge.fromFile, repo ?? (multi ? edge.importerRepo : undefined)))
      continue;
    const line = edge.nameLine ?? edge.line;
    const hit = unseenImportHit(edge.fromFile, line, name, repo, seen);
    if (hit) hits.push(hit);
  }
  return hits;
}
