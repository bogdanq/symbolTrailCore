import { decl, fact, project } from "../fixture.ts";

export function repoHeaders(text: string, repo: string): number {
  return text.split("\n").filter((line) => line.trim() === `repo ${repo}`)
    .length;
}

export function usageGraph(repo: string) {
  const target = decl(
    "a.js",
    "foo",
    1,
  );

  const origin = { file: "a.js", symbol: target.symbol, repo: "one" };

  return {
    ...project({
      "a.js": { facts: [target], exports: ["foo"] },
      "b.js": [
        fact(
          "b.js",
          "call",
          "foo",
          2,
          { origin },
        ),
        fact(
          "b.js",
          "ref",
          "foo",
          3,
          { origin, access: "read" },
        ),
      ],
      "b.test.js": {
        tag: "test",
        facts: [
          fact(
            "b.test.js",
            "call",
            "foo",
            2,
            { origin },
          ),
        ],
      },
    }),
    repo,
  };
}

export function mapGraph(repo: string) {
  const target = decl(
    "src/area/a.js",
    "target",
    1,
  );

  return {
    ...project({
      "src/area/a.js": {
        facts: [target],
        exports: ["target"],
        in: [{ from: "other.js", kind: "import", specifiers: ["target"] }],
      },
      "src/area/use.js": [
        fact(
          "src/area/use.js",
          "call",
          "target",
          1,
          {
            origin: { file: "src/area/a.js", symbol: target.symbol },
          },
        ),
      ],
      "other.js": {
        facts: [
          fact(
            "other.js",
            "call",
            "target",
            1,
            {
              origin: { file: "src/area/a.js", symbol: target.symbol },
            },
          ),
        ],
        out: [{ to: "src/area/a.js", kind: "import", specifiers: ["target"] }],
      },
    }),
    repo,
    gitMap: {
      commits: { aaa: { author: "t", at: "2026-01-01", message: "fixture" } },
      blame: { "src/area/a.js": [{ start: 1, end: 1, sha: "aaa" }] },
      decl_lines: {},
      sha_points: {},
    },
  };
}
