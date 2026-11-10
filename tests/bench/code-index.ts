/** Ручной замер CPU-стадий без TSC, git-процессов и модели: npx tsx tests/bench/code-index.ts. */
import { createHash } from "node:crypto";
import path from "node:path";
import { buildFileGraph, type Node } from "../../src/code-index/file-graph";
import { buildFactsMap, type Fact } from "../../src/code-index/fact-graph";
import { finishGitMap } from "../../src/code-index/git";
import { createJavascriptPack } from "../../src/code-index/lang";
import { withFixture } from "../../src/test/pipeline.ts";

const WARMUP_RUNS = 1;
const MEASURED_RUNS = 3;
const LOCAL_FUNCTIONS = 2000;
const REEXPORT_LEVELS = 16;
const GIT_DECLARATIONS = 1000;
const LINES_PER_DECLARATION = 20;

function measure(run: () => unknown): { medianMs: number; digest: string } {
  const samples: number[] = [];
  let result: unknown;

  for (let index = 0; index < WARMUP_RUNS + MEASURED_RUNS; index++) {
    const start = performance.now();

    result = run();

    if (index >= WARMUP_RUNS) samples.push(performance.now() - start);
  }

  samples.sort((a, b) => a - b);

  return {
    medianMs: Math.round(samples[Math.floor(samples.length / 2)]! * 100) / 100,
    digest: createHash("sha256").update(JSON.stringify(result)).digest("hex"),
  };
}

const localSource = Array.from(
  { length: LOCAL_FUNCTIONS },
  (_, index) =>
    `function foo${index}(value) { const x${index} = value; return x${index}; }\nfoo${index}(0);`,
).join("\n");

const localOrigins = withFixture({ "a.js": localSource }, (root) => {
  const { fileMap } = buildFileGraph(root, createJavascriptPack(root));

  return measure(() => buildFactsMap(fileMap, { deferTypes: true }));
});

const barrelFiles: Record<string, string> = { "empty.js": "// empty\n" };

for (let level = 0; level < REEXPORT_LEVELS; level++) {
  const targets = level ? [`a${level - 1}.js`, `b${level - 1}.js`] : ["empty.js"];

  for (const prefix of ["a", "b"]) {
    barrelFiles[`${prefix}${level}.js`] = targets
      .map((file) => `export * from "./${file}";`)
      .join("\n");
  }
}

const emptyReexports = withFixture(barrelFiles, (root) => {
  const pack = createJavascriptPack(root);

  return measure(() => {
    const { fileMap } = buildFileGraph(root, pack);

    return Object.values(fileMap).map(({ id, out, in: incoming, exports }) => ({
      id,
      out,
      in: incoming,
      exports,
    }));
  });
});

const gitSource = "x\n".repeat(GIT_DECLARATIONS * LINES_PER_DECLARATION);
const gitRanges = withFixture({ "a.js": gitSource }, (root) => {
  const fileMap: Record<string, Node> = {
    "a.js": {
      id: "a.js",
      absPath: path.join(root, "a.js"),
      out: [],
      in: [],
      exports: {},
    },
  };
  const facts: Fact[] = Array.from({ length: GIT_DECLARATIONS }, (_, index) => ({
    role: "decl",
    declKind: "function",
    name: `foo${index}`,
    symbol: `symbol${index}`,
    line: index * LINES_PER_DECLARATION + 1,
    span_start: index * LINES_PER_DECLARATION * "x\n".length,
    span_end: (index + 1) * LINES_PER_DECLARATION * "x\n".length,
  }));

  return measure(() =>
    finishGitMap(
      fileMap,
      { "a.js": { facts } },
      {
        blame: {
          "a.js": [
            { start: 1, end: GIT_DECLARATIONS * LINES_PER_DECLARATION, sha: "sha" },
          ],
        },
        blameIds: ["a.js"],
        commits: { sha: { author: "a", at: "", message: "" } },
      },
    ),
  );
});

console.log(JSON.stringify(
  { localOrigins, emptyReexports, gitRanges },
  null,
  2,
));
