/** Моки FactsMap для сквозных query-тестов. */
import { embed } from "../../code-index/chunk";
import type { FactsMap } from "../../code-index/fact-graph/index";
import type { ChunkMap } from "../../code-index/chunk";
import type { GitMap, IssueMap } from "../../code-index/git";
import type { Node } from "../../code-index/file-graph/types";
import { graphFromMaps } from "../load";
import type { FileMap } from "../types";

export function file(id: string, extra: Partial<Node> = {}): Node {
  return {
    id,
    absPath: extra.absPath ?? "/proj/" + id,
    out: extra.out ?? [],
    in: extra.in ?? [],
    exports: extra.exports ?? {},
    ...(extra.tag ? { tag: extra.tag } : {}),
  };
}

export function sample() {
  const fileMap: FileMap = {
    "a.js": file("a.js", {
      exports: { foo: { file: "a.js", line: 1 } },
      in: [{ from: "b.js", kind: "import", specifiers: ["foo"], line: 1 }],
    }),
    "b.js": file("b.js", {
      out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
    }),
    "c.js": file("c.js", {
      exports: { foo: { file: "c.js", line: 1 } },
    }),
  };

  const factsMap: FactsMap = {
    "a.js": {
      facts: [
        {
          role: "decl",
          name: "foo",
          symbol: "a.js///foo/function",
          line: 1,
          declKind: "function",
          signature: "function foo()",
          span_start: 0,
          span_end: 20,
        },
        {
          role: "call",
          name: "bar",
          symbol: "a.js/foo//bar/call",
          line: 2,
          inFunction: "foo",
          parent: "a.js///foo/function",
        },
        {
          role: "decl",
          name: "x",
          symbol: "a.js/foo//x/variable",
          line: 3,
          declKind: "variable",
          inFunction: "foo",
          parent: "a.js///foo/function",
        },
      ],
    },
    "b.js": {
      facts: [
        {
          role: "call",
          name: "foo",
          symbol: "b.js/main//foo/call",
          line: 4,
          inFunction: "main",
          origin: { file: "a.js", symbol: "a.js///foo/function" },
          likely: "imported",
        },
        {
          role: "ref",
          name: "foo",
          symbol: "b.js/main//foo/ref",
          line: 5,
          inFunction: "main",
          origin: { file: "a.js", symbol: "a.js///foo/function" },
          likely: "imported",
          access: "read",
        },
      ],
    },
    "c.js": {
      facts: [
        {
          role: "decl",
          name: "foo",
          symbol: "c.js///foo/function",
          line: 1,
          declKind: "function",
        },
        {
          role: "call",
          name: "foo",
          symbol: "c.js/main//foo/call",
          line: 2,
          inFunction: "main",
          origin: { file: "c.js", symbol: "c.js///foo/function" },
        },
      ],
    },
  };

  return graphFromMaps(
    fileMap,
    factsMap,
    { root: "/proj" },
  );
}

export const GIT_SHA = "a1b2c3d";
export const GIT_SHA_BODY = "b2c3d4e";

function mockIssues(): IssueMap["issues"] {
  return {
    "GRAPH-7": {
      id: "GRAPH-7",
      title: "Export foo from a.js",
      status: "done",
      url: "mock://issues/GRAPH-7",
    },
    "GRAPH-12": {
      id: "GRAPH-12",
      title: "foo rejects empty input",
      status: "done",
      url: "mock://issues/GRAPH-12",
    },
    "GRAPH-20": {
      id: "GRAPH-20",
      title: "Call foo from b.js",
      status: "done",
      url: "mock://issues/GRAPH-20",
    },
  };
}

export function sampleGit(opts?: {
  commitIssue?: boolean;
  dirtyFiles?: string[];
}) {
  const base = sample();

  const gitMap: GitMap = {
    commits: {
      [GIT_SHA]: {
        author: "t",
        at: "2024-01-02T00:00:00Z",
        message: "foo: reject empty GRAPH-12",
      },
    },
    blame: {
      "a.js": [{ start: 1, end: 3, sha: GIT_SHA }],
    },
    decl_lines: {
      "a.js///foo/function": {
        file: "a.js",
        symbol: "a.js///foo/function",
        line_start: 1,
        line_end: 3,
      },
    },
    sha_points: {
      [GIT_SHA]: [{ file: "a.js", symbol: "a.js///foo/function" }],
    },
  };

  const issueMap: IssueMap = {
    issues: mockIssues(),
    commit_issue:
      opts?.commitIssue === false ? {} : { [GIT_SHA]: ["GRAPH-12"] },
  };

  return graphFromMaps(
    base.fileMap,
    base.factsMap,
    base.meta,
    {
      gitMap,
      issueMap,
      ...(opts?.dirtyFiles?.length ? { dirtyFiles: opts.dirtyFiles } : {}),
    },
  );
}

/** Header sha vs body sha on foo span (L1 vs L2–L3). */
export function sampleGitSplit() {
  const base = sampleGit();

  const gitMap: GitMap = {
    commits: {
      [GIT_SHA]: {
        author: "t",
        at: "2024-01-02T00:00:00Z",
        message: "export foo GRAPH-7",
      },
      [GIT_SHA_BODY]: {
        author: "u",
        at: "2024-01-03T00:00:00Z",
        message: "foo: reject empty GRAPH-12",
      },
    },
    blame: {
      "a.js": [
        { start: 1, end: 1, sha: GIT_SHA },
        { start: 2, end: 3, sha: GIT_SHA_BODY },
      ],
    },
    decl_lines: {
      "a.js///foo/function": {
        file: "a.js",
        symbol: "a.js///foo/function",
        line_start: 1,
        line_end: 3,
      },
    },
    sha_points: {
      [GIT_SHA]: [{ file: "a.js", symbol: "a.js///foo/function" }],
      [GIT_SHA_BODY]: [{ file: "a.js", symbol: "a.js///foo/function" }],
    },
  };

  const issueMap: IssueMap = {
    issues: mockIssues(),
    commit_issue: { [GIT_SHA]: ["GRAPH-7"], [GIT_SHA_BODY]: ["GRAPH-12"] },
  };

  return graphFromMaps(
    base.fileMap,
    base.factsMap,
    base.meta,
    { gitMap, issueMap },
  );
}

export const GIT_SHA_CLASS_HEAD = "c1a5501";
export const GIT_SHA_METH = "de7d0d2";
export const GIT_SHA_CLASS_TAIL = "c1a5503";

/** class C span vs narrow meth span (sha_points). */
export function sampleGitClassMeth() {
  const gitMap: GitMap = {
    commits: {
      [GIT_SHA_CLASS_HEAD]: {
        author: "t",
        at: "2024-01-01T00:00:00Z",
        message: "class C shell",
      },
      [GIT_SHA_METH]: {
        author: "u",
        at: "2024-01-02T00:00:00Z",
        message: "meth body",
      },
      [GIT_SHA_CLASS_TAIL]: {
        author: "v",
        at: "2024-01-03T00:00:00Z",
        message: "class C close",
      },
    },
    blame: {
      "a.js": [
        { start: 1, end: 2, sha: GIT_SHA_CLASS_HEAD },
        { start: 3, end: 6, sha: GIT_SHA_METH },
        { start: 7, end: 8, sha: GIT_SHA_CLASS_TAIL },
      ],
    },
    decl_lines: {
      "a.js///C/class": {
        file: "a.js",
        symbol: "a.js///C/class",
        line_start: 1,
        line_end: 8,
      },
      "a.js/C//meth/method": {
        file: "a.js",
        symbol: "a.js/C//meth/method",
        line_start: 3,
        line_end: 6,
      },
    },
    sha_points: {
      [GIT_SHA_CLASS_HEAD]: [{ file: "a.js", symbol: "a.js///C/class" }],
      [GIT_SHA_METH]: [{ file: "a.js", symbol: "a.js/C//meth/method" }],
      [GIT_SHA_CLASS_TAIL]: [{ file: "a.js", symbol: "a.js///C/class" }],
    },
  };

  return graphFromMaps(
    {
      "a.js": file("a.js", { exports: { C: { file: "a.js", line: 1 } } }),
    },
    {
      "a.js": {
        facts: [
          {
            role: "decl",
            name: "C",
            symbol: "a.js///C/class",
            line: 1,
            declKind: "class",
          },
          {
            role: "decl",
            name: "meth",
            symbol: "a.js/C//meth/method",
            line: 3,
            declKind: "method",
            inClass: "C",
          },
        ],
      },
    },
    { root: "/proj" },
    { gitMap },
  );
}

export async function chunk(
  file: string,
  text: string,
  extra: { symbol?: string; line?: number } = {},
): Promise<ChunkMap["chunks"][number]> {
  return {
    file,
    line: extra.line ?? 1,
    span_start: 0,
    span_end: text.length,
    text,
    embedding: await embed(text),
    ...(extra.symbol ? { symbol: extra.symbol } : {}),
  };
}

export async function sampleChunks() {
  const base = sample();

  const chunkMap: ChunkMap = {
    chunks: [
      await chunk(
        "a.js",
        "foo rejects empty",
        {
          symbol: "a.js///foo/function",
          line: 1,
        },
      ),
      await chunk("b.js", "side effect module"),
    ],
  };

  return graphFromMaps(
    base.fileMap,
    base.factsMap,
    base.meta,
    { chunkMap },
  );
}

export async function sampleTestTag() {
  return graphFromMaps(
    {
      "a.js": file("a.js", {
        exports: { foo: { file: "a.js", line: 1 } },
        in: [
          { from: "b.js", kind: "import", specifiers: ["foo"], line: 1 },
          { from: "a.test.js", kind: "import", specifiers: ["foo"], line: 1 },
        ],
      }),
      "b.js": file("b.js", {
        out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
      }),
      "a.test.js": file("a.test.js", {
        tag: "test",
        out: [{ to: "a.js", kind: "import", specifiers: ["foo"] }],
      }),
    },
    {
      "a.js": {
        facts: [
          {
            role: "decl",
            name: "foo",
            symbol: "a.js///foo/function",
            line: 1,
            declKind: "function",
          },
        ],
      },
      "b.js": {
        facts: [
          {
            role: "call",
            name: "foo",
            symbol: "b.js///foo/call",
            line: 2,
            origin: { file: "a.js", symbol: "a.js///foo/function" },
          },
        ],
      },
      "a.test.js": {
        facts: [
          {
            role: "call",
            name: "foo",
            symbol: "a.test.js//x/foo/call",
            line: 2,
            origin: { file: "a.js", symbol: "a.js///foo/function" },
          },
        ],
      },
    },
    { root: "/proj" },
    {
      chunkMap: {
        chunks: [
          await chunk(
            "a.js",
            "foo rejects empty",
            { symbol: "a.js///foo/function" },
          ),
          await chunk("b.js", "foo rejects empty side effect"),
          await chunk("a.test.js", "foo rejects empty in test"),
        ],
      },
    },
  );
}
