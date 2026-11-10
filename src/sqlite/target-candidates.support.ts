/** Независимая фикстура нескольких индексных и внешних целей одного использования. */
import type { Fact, LibCard } from "../code-index/fact-graph";
import type { RepoMaps } from "./store";

export const CANDIDATE_FILE = "entry.ts";
export const CANDIDATE_META = { root: "/app", at: "test", configuration: {} };

export function candidateLibraries(): LibCard[] {
  return [
    {
      pkg: "outside",
      name: "run",
      signature: "run(): void",
      version: "1.0.0",
      symbol: "index.d.ts/Left#run().",
    },
    {
      pkg: "outside",
      name: "run",
      signature: "run(): void",
      version: "1.0.0",
      symbol: "index.d.ts/Right#run().",
    },
    {
      pkg: "outside",
      name: "run",
      signature: "run(): void",
      version: "2.0.0",
      symbol: "index.d.ts/Left#run().",
    },
  ];
}

export function candidateMaps(): RepoMaps {
  const facts: Fact[] = [
    {
      role: "call",
      name: "run",
      symbol: "entry.ts//first/run/call",
      line: 1,
      name_start: 4,
      name_end: 7,
      targetCandidates: {
        reason: "union",
        complete: true,
        targets: [
          {
            kind: "indexed",
            file: "types.ts",
            symbol: "Left.run",
            target: "contract",
          },
          {
            kind: "indexed",
            file: "types.ts",
            symbol: "Right.run",
            repo: "other",
            target: "binding",
          },
          { kind: "library", lib: { pkg: "outside", name: "run", i: 0 } },
          { kind: "library", lib: { pkg: "outside", name: "run", i: 1 } },
        ],
      },
    },
    {
      role: "ref",
      name: "run",
      symbol: "entry.ts//second/run/ref",
      line: 2,
      targetCandidates: {
        reason: "intersection",
        complete: false,
        targets: [
          {
            kind: "indexed",
            file: "types.ts",
            symbol: "Left.run",
            target: "declaration",
          },
        ],
      },
    },
    {
      role: "call",
      name: "run",
      symbol: "entry.ts//third/run/call",
      line: 3,
      lib: { pkg: "outside", name: "run", i: 2 },
    },
  ];

  return {
    fileMap: {
      [CANDIDATE_FILE]: {
        id: CANDIDATE_FILE,
        absPath: `/app/${CANDIDATE_FILE}`,
        out: [],
        in: [],
        exports: {},
      },
    },
    factsMap: { [CANDIDATE_FILE]: { facts } },
    libs: candidateLibraries(),
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}
