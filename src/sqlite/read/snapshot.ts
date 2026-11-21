/** Сборка снимка из независимых SQL-читателей. */
import type { FactsMap } from "../../code-index/fact-graph";
import type { IndexDb } from "../open";
import type { RepoSnapshot } from "../types";
import { readFacts } from "./snapshot-facts";
import { readFileSkeleton } from "./file-graph";
import { readGit } from "./snapshot/git";
import { readIssues } from "./snapshot/issues";
import { readChunks } from "./snapshot/chunks";

type RepoRow = {
  name: string;
  root: string;
  pkg: string | null;
  at: string;
  head_sha: string | null;
};

function readRepoRow(db: IndexDb, repoName: string): RepoRow | undefined {
  return db
    .prepare("SELECT name, root, pkg, at, head_sha FROM repo WHERE name = ?")
    .get(repoName) as RepoRow | undefined;
}

export function readFactsMap(
  db: IndexDb,
  repoName: string,
  options?: {
    skipFiles?: readonly string[];
    declarationsOnly?: boolean;
    files?: readonly string[];
  },
): FactsMap {
  return readFacts(
    db,
    repoName,
    options?.skipFiles,
    options?.declarationsOnly,
    options?.files,
  ).factsMap;
}

export function readSnapshot(
  db: IndexDb,
  repoName: string,
): RepoSnapshot | undefined {
  const repo = readRepoRow(db, repoName);

  if (!repo) return undefined;

  const fileMap = readFileSkeleton(db, repoName);

  const { factsMap, libs } = readFacts(db, repoName);

  const snap: RepoSnapshot = {
    fileMap,
    factsMap,
    gitMap: readGit(db, repoName),
    issueMap: readIssues(db, repoName),
    chunkMap: readChunks(db, repoName),
    meta: { root: repo.root, at: repo.at, headSha: repo.head_sha },
  };

  if (repo.pkg != null) snap.pkg = repo.pkg;

  if (libs.length > 0) snap.libs = libs;

  return snap;
}
