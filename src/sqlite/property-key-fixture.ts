/** Независимые факты одного токена для SQL-публикаций. */
import type { Fact } from "../code-index/fact-graph";
import type { RepoMaps } from "./store";

export const FILE = "entry.ts";
export const META = { root: "/app", at: "test", configuration: {} };
export const PROPERTY = "options.ts/Options//handler/variable";

export function factsAtOneToken(): Fact[] {
  const binding = `${FILE}//consume/handler/parameter`;

  return [
    {
      role: "decl",
      declKind: "parameter",
      name: "handler",
      symbol: binding,
      line: 1,
      name_start: 20,
      name_end: 27,
      span_start: 20,
      span_end: 27,
    },
    {
      role: "ref",
      referenceKind: "property-key",
      name: "handler",
      symbol: `${FILE}//consume/handler/ref`,
      line: 1,
      name_start: 20,
      name_end: 27,
      origin: { file: "options.ts", symbol: PROPERTY },
      originResolution: { source: "typescript", target: "contract" },
    },
    {
      role: "ref",
      name: "handler",
      symbol: `${FILE}//consume/handler/ref`,
      line: 1,
      name_start: 20,
      name_end: 27,
      origin: { file: FILE, symbol: binding },
      originResolution: { source: "local", target: "binding" },
      binding: { file: FILE, symbol: binding },
      access: "read",
    },
  ];
}

export function mapsFor(facts: Fact[]): RepoMaps {
  return {
    fileMap: {
      [FILE]: {
        id: FILE,
        absPath: `/app/${FILE}`,
        in: [],
        out: [],
        exports: {},
      },
    },
    factsMap: { [FILE]: { facts } },
    gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
    issueMap: { issues: {}, commit_issue: {} },
    chunkMap: { chunks: [] },
  };
}
