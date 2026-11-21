import type { WriteLifecycle } from "./write-lifecycle.ts";
import {
  writeRepo,
  type IndexDb,
  type RepoWritePlan,
} from "../../../sqlite/store.ts";
import { optionalLibs } from "../../fact-graph/libraries/cards.ts";
import type { Node } from "../../file-graph/types.ts";
import type { PipelineResult } from "./persist-types.ts";

export function commitToDb(
  db: IndexDb,
  repoName: string,
  rootPath: string,
  fileMap: Record<string, Node>,
  built: PipelineResult,
  pkg: string | undefined,
  plan: RepoWritePlan | null,
  onWrite?: (phase: "start" | "end") => void,
  alias?: string,
  lifecycle?: WriteLifecycle,
): void {
  lifecycle?.enterWrite?.();

  try {
    onWrite?.("start");

    writeRepo(
      db,
      repoName,
      {
        fileMap,
        ...(built.syntax ? { syntax: built.syntax } : {}),
        ...(built.source ? { source: built.source } : {}),
        factsMap: built.factsMap,
        gitMap: built.gitMap,
        issueMap: built.issueMap,
        chunkMap: built.chunkMap,
        ...(built.encodedSyntax ? { encodedSyntax: built.encodedSyntax } : {}),
        ...optionalLibs(built.factsMap),
      },
      {
        root: rootPath,
        at: new Date().toISOString(),
        configuration: built.configuration,
        ...(pkg ? { pkg } : {}),
        ...(alias ? { alias } : {}),
      },
      plan,
    );

    onWrite?.("end");
  }

  finally {
    lifecycle?.leaveWrite?.();
  }
}
