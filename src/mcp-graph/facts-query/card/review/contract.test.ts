import { sourceRanges } from "../../../source-assertion-fixture.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { it } from "node:test";
import { extractFacts } from "../../../../code-index/lang/index.ts";
import {
  openIndex,
  writeRepo,
  readFileSkeleton,
} from "../../../../sqlite/store.ts";
import { runCardTool as deliverCard } from "../../../dispatch.ts";
import { collectDelivery as runCardTool } from "../../../context-delivery-fixture.ts";
import { graphFromMaps, indexFromMaps } from "../../../load.ts";
import { project, withFiles } from "../fixture.ts";
import { commit } from "./tests/fixture.ts";

function reviewGraph(root: string, sources: Record<string, string>) {
  return project(
    Object.fromEntries(
      Object.entries(sources).map(([file, source]) => {
        const facts = extractFacts(source, file).facts;

        for (const fact of facts) {
          if (fact.role === "call" && fact.name === "foo") {
            fact.origin = { file: "a.js", symbol: "a.js///foo/function" };
          }
        }

        return [file, { absPath: path.join(root, file), facts }];
      }),
    ),
    root,
  );
}

function changed(root: string): string {
  fs.writeFileSync(
    path.join(root, "a.js"),
    "export function foo() {\n  return 2;\n}\n",
  );

  return execFileSync(
    "git",
    ["diff", "HEAD", "--", "a.js"],
    {
      cwd: root,
      encoding: "utf8",
    },
  ).trimEnd();
}

it("review delivers raw diff and all 120 consumer bodies through bounded responses", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    ...Object.fromEntries(
      Array.from({ length: 120 }, (_, index) => [
        `use${index}.js`,
        `function use${index}() {\n  return foo('${"x".repeat(1750)}');\n}\n`,
      ]),
    ),
  };

  await withFiles(sources, async (root) => {
    commit(root);
    const graph = reviewGraph(root, sources);
    const raw = changed(root);

    const initial = await deliverCard(
      graph,
      "review",
      { queries: [{ files: ["a.js"] }] },
    );

    assert.ok(initial.length <= 16_000, String(initial.length));
    assert.match(initial, /more: "page:3\./);

    const text = await runCardTool(
      graph,
      "review",
      { queries: [{ files: ["a.js"] }] },
    );

    assert.ok(text.includes(raw));
    assert.doesNotMatch(text, /^response-too-large:|^page |^source-omitted /m);
    assert.doesNotMatch(text, /^context omitted /m);

    for (let index = 0; index < 120; index++) {
      assert.match(text, new RegExp(`use${index}\\.js:2:10 call foo`));

      assert.equal(
        (text.match(new RegExp(`^\\[SOURCE\\] use${index}\\.js$`, "gm")) ?? [])
          .length,
        1,
      );
    }
  });
});

for (const extension of ["js", "ts"]) {
  it(`review retains both ${extension} calls on one line with and without current source`, async () => {
    const outside = `outside.${extension}`;

    const sources = {
      "a.js": "export function foo() {\n  return 1;\n}\n",
      [outside]: "function outside() {\n  foo(); foo();\n}\n",
    };

    await withFiles(sources, async (root, abs) => {
      commit(root);
      const graph = reviewGraph(root, sources);
      changed(root);

      const text = await runCardTool(
        graph,
        "review",
        { queries: [{ files: ["a.js"] }] },
      );

      assert.match(text, /2:3\b/);
      assert.match(text, /2:10\b/);
      fs.unlinkSync(abs[outside]!);

      const missing = await runCardTool(
        graph,
        "review",
        { queries: [{ files: ["a.js"] }] },
      );

      const calls = graph.factsMap[outside]!.facts.filter(
        (fact) => fact.role === "call",
      );

      for (const call of calls) {
        assert.ok(
          missing.includes(`@${call.call_start}-${call.call_end}`),
          missing,
        );
      }

      assert.doesNotMatch(missing, /2:(?:3|10)\b/);
    });
  });
}

it("review scope distinguishes equal file paths in other repositories", async () => {
  await withFiles(
    { "a.js": "export function foo() {\n  return 1;\n}\n" },
    async (root) => {
      commit(root);

      const app = {
        ...reviewGraph(root, {
          "a.js": fs.readFileSync(path.join(root, "a.js"), "utf8"),
        }),
        repo: "app",
      };

      const other = {
        ...project({
          "a.js": [
            {
              role: "call",
              name: "foo",
              symbol: "a.js///foo/call",
              line: 7,
              origin: {
                file: "a.js",
                symbol: "a.js///foo/function",
                repo: "app",
              },
            },
          ],
        }),
        repo: "other",
      };

      changed(root);

      const index = indexFromMaps([app, other], {
        root,
        roots: [{ name: "app", path: root }],
      });

      const text = await runCardTool(
        index,
        "review",
        { queries: [{ files: ["a.js"], repo: "app" }] },
      );

      assert.match(text, /other\n/);
      assert.match(text, /a\.js:7 call foo/);
    },
  );
});

it("review keeps the whole files scope and excludes its binding source", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    "inside.js": "export const invoke = foo;\nfoo();\n",
    "outside.js":
      "import { invoke } from './inside.js';\nfunction outside() {\n  return invoke();\n}\n",
  };

  await withFiles(sources, async (root) => {
    commit(root);
    const graph = reviewGraph(root, sources);

    const call = graph.factsMap["outside.js"]!.facts.find(
      (fact) => fact.role === "call",
    )!;

    call.origin = { file: "a.js", symbol: "a.js///foo/function" };
    call.binding = { file: "inside.js", symbol: "inside.js///invoke/variable" };
    changed(root);

    const text = await runCardTool(
      graph,
      "review",
      { queries: [{ files: ["a.js", "inside.js"] }] },
    );

    assert.match(text, /inside\.js no-diff/);
    assert.match(text, /outside\.js:3:10 call invoke/);

    assert.doesNotMatch(
      text,
      /^source (?:inside|a)\.js(?::|$)|inside\.js:2.*call foo/m,
    );

    assert.match(text, /^\[SOURCE\] outside\.js\n1 import /m);
    assert.match(text, /^2 function outside\(\)/m);
    assert.equal((text.match(/^\[SOURCE\] outside\.js$/gm) ?? []).length, 1);
    assert.doesNotMatch(text, /^binding .*inside\.js:/m);
  });
});

it("review delivers oversized raw diffs and reports Git buffer overflow explicitly", async () => {
  for (const size of [70_000, 1_100_000]) {
    const sources = { "a.js": "export function foo() { return 1; }\n" };

    await withFiles(sources, async (root) => {
      commit(root);
      const graph = reviewGraph(root, sources);

      fs.writeFileSync(
        path.join(root, "a.js"),
        `export function foo() { return '${"x".repeat(size)}'; }\n`,
      );

      const text = await runCardTool(
        graph,
        "review",
        { queries: [{ files: ["a.js"] }] },
      );

      assert.doesNotMatch(text, /no-diff|^page /m);

      if (size === 70_000) {
        assert.doesNotMatch(text, /^response-too-large:/m);
        assert.ok(text.includes("x".repeat(size)));
        assert.match(text, /diff --git a\/a.js b\/a.js/);
      }

      else {
        assert.match(text, /^response-too-large:/m);
      }
    });
  }
});

it("review distinguishes Git failures from a clean indexed file", async () => {
  await withFiles({ "a.js": "export function foo() {}\n" }, async (root) => {
    const graph = reviewGraph(root, { "a.js": "export function foo() {}\n" });

    const text = await runCardTool(
      graph,
      "review",
      { queries: [{ files: ["a.js"] }] },
    );

    assert.match(text, /^review-error:/m);
    assert.doesNotMatch(text, /no-diff/);
  });
});

it("review delivers long bodies and refreshes source without changing links", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    "outside.js": `function outside() {\n  foo('${"x".repeat(6000)}');\n  foo('${"y".repeat(6000)}');\n}\n`,
  };

  await withFiles(sources, async (root, abs) => {
    commit(root);
    const graph = reviewGraph(root, sources);
    changed(root);
    const query = { queries: [{ files: ["a.js"] }] };

    const text = await runCardTool(
      graph,
      "review",
      query,
    );

    assert.match(text, /2:3\b/);
    assert.match(text, /3:3\b/);

    assert.deepEqual(sourceRanges(text, "outside.js"), [
      "source outside.js:1-4",
    ]);

    assert.ok(text.includes("x".repeat(6000)));
    assert.ok(text.includes("y".repeat(6000)));
    assert.doesNotMatch(text, /truncated|^context omitted /m);
    fs.unlinkSync(abs["outside.js"]!);

    const missing = await runCardTool(
      graph,
      "review",
      query,
    );

    assert.match(missing, /reasons unavailable/);
    assert.doesNotMatch(missing, /truncated|xxxxx|yyyyy/);
  });
});

it("review delivers complete source independently within eight batch scopes", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    "outside.js": "function outside() {\n  foo();\n  foo();\n}\n",
  };

  await withFiles(sources, async (root) => {
    commit(root);
    const graph = reviewGraph(root, sources);
    changed(root);

    const text = await runCardTool(
      graph,
      "review",
      {
        queries: Array.from({ length: 8 }, (_, index) => ({
          files: index % 2 ? ["a.js", "outside.js"] : ["a.js"],
        })),
      },
    );

    assert.equal((text.match(/^\[SOURCE\] outside\.js$/gm) ?? []).length, 4);
    const blocks = text.split(/^\[\d+\]\n/gm).slice(1);
    assert.equal(blocks.length, 8);

    for (const [index, block] of blocks.entries()) {
      assert.match(block, /diff --git a\/a.js b\/a.js/);
      assert.doesNotMatch(block, /^page |response-too-large/m);

      if (index % 2) {
        assert.match(block, /outside\.js no-diff/);
        assert.doesNotMatch(block, /^foo a\.js:/m);
      }

      else {
        assert.match(block, /2:3\b/);
        assert.match(block, /3:3\b/);

        assert.equal(
          (block.match(/^\[SOURCE\] outside\.js$/gm) ?? []).length,
          1,
        );
      }
    }
  });
});

it("review maps and SQLite deliver identical full external selections and context", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    "outside.js": "function outside() {\n  foo(); foo();\n}\n",
  };

  await withFiles(sources, async (root) => {
    commit(root);
    const graph = reviewGraph(root, sources);
    changed(root);
    const db = openIndex(":memory:");

    try {
      writeRepo(
        db,
        "app",
        {
          fileMap: graph.fileMap,
          factsMap: graph.factsMap,
          gitMap: { commits: {}, blame: {}, decl_lines: {}, sha_points: {} },
          issueMap: { issues: {}, commit_issue: {} },
          chunkMap: { chunks: [] },
        },
        { root, at: "review-contract" },
      );

      const sql = graphFromMaps(
        readFileSkeleton(db, "app"),
        {},
        graph.meta,
      );

      sql.sql = { db, repo: "app" };
      const index = indexFromMaps([sql], graph.meta);
      index.db = db;
      index.dbPath = ":memory:";
      const args = { queries: [{ files: ["a.js"] }] };

      const expected = await runCardTool(
        graph,
        "review",
        args,
      );

      assert.equal(
        await runCardTool(
          index,
          "review",
          args,
        ),
        expected,
      );

      assert.match(expected, /2:3\b/);
      assert.match(expected, /2:10\b/);
    }

    finally {
      db.close();
    }
  });
});

it("review delivers every external address even when the selection exceeds one response", async () => {
  for (const count of [300, 5000]) {
    const sources = {
      "a.js": "export function foo() {\n  return 1;\n}\n",
      "outside.js": "foo();\n".repeat(count),
    };

    await withFiles(sources, async (root) => {
      commit(root);
      const graph = reviewGraph(root, sources);
      changed(root);

      const text = await runCardTool(
        graph,
        "review",
        { queries: [{ files: ["a.js"] }] },
      );

      assert.doesNotMatch(text, /^page /m);
      assert.doesNotMatch(text, /response-too-large/);

      const coordinates = [...text.matchAll(/\b(\d+):1@(\d+)-(\d+)\b/g)].map(
        (match) => match.slice(1).map(Number),
      );

      assert.deepEqual(
        coordinates,
        Array.from({ length: count }, (_, index) => [
          index + 1,
          index * 7,
          index * 7 + 5,
        ]),
      );
    });
  }
});

it("review delivers all code independently after a bounded initial batch", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    ...Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [
        `use${index}.js`,
        `function use${index}() {\n  return foo('${"x".repeat(1750)}');\n}\n`,
      ]),
    ),
  };

  await withFiles(sources, async (root) => {
    commit(root);
    const graph = reviewGraph(root, sources);
    changed(root);

    const args = {
      queries: Array.from({ length: 8 }, () => ({ files: ["a.js"] })),
    };

    const initial = await deliverCard(
      graph,
      "review",
      args,
    );

    assert.ok(initial.length <= 8 * 11_000, String(initial.length));
    assert.match(initial, /more: "page:3\./);

    const rich = await runCardTool(
      graph,
      "review",
      args,
    );

    assert.doesNotMatch(rich, /response-too-large|^page |^source-omitted /m);
    assert.doesNotMatch(rich, /^context omitted /m);

    const blocks = rich.split(/^\[\d+\]\n/gm).slice(1);
    assert.equal(blocks.length, 8);

    const independent = await runCardTool(
      graph,
      "review",
      { queries: [args.queries[0]] },
    );

    for (const block of blocks) {
      for (let index = 0; index < 20; index++) {
        assert.match(block, new RegExp(`use${index}\\.js:2:10 call foo`));

        assert.equal(
          (
            block.match(new RegExp(`^\\[SOURCE\\] use${index}\\.js$`, "gm")) ??
            []
          ).length,
          1,
        );
      }

      assert.equal(block.trim(), independent.trim());
    }
  });
});

it("review preserves a mode-only raw diff without calling it no-diff", async () => {
  const sources = { "a.js": "export function foo() {}\n" };

  await withFiles(sources, async (root, abs) => {
    commit(root);

    execFileSync(
      "git",
      ["config", "core.filemode", "true"],
      { cwd: root },
    );

    fs.chmodSync(abs["a.js"]!, 0o755);

    const text = await runCardTool(
      reviewGraph(root, sources),
      "review",
      { queries: [{ files: ["a.js"] }] },
    );

    assert.match(text, /old mode 100644\nnew mode 100755/);
    assert.doesNotMatch(text, /no-diff|^page /m);
  });
});

it("review retains more than 40 fallback sites after rebuilding a renamed declaration", async () => {
  const sources = {
    "a.js": "export function foo() {\n  return 1;\n}\n",
    "outside.js": "foo();\n".repeat(60),
  };

  await withFiles(sources, async (root) => {
    commit(root);
    const renamed = sources["a.js"].replace("foo", "bar");
    fs.writeFileSync(path.join(root, "a.js"), renamed);
    const graph = reviewGraph(root, { ...sources, "a.js": renamed });

    const text = await runCardTool(
      graph,
      "review",
      { queries: [{ files: ["a.js"] }] },
    );

    assert.match(text, /-export function foo/);
    assert.match(text, /\+export function bar/);

    const coordinates = [...text.matchAll(/\b(\d+):1@(\d+)-(\d+)\b/g)].map(
      (match) => match.slice(1).map(Number),
    );

    assert.deepEqual(
      coordinates,
      Array.from({ length: 60 }, (_, index) => [
        index + 1,
        index * 7,
        index * 7 + 5,
      ]),
    );

    assert.doesNotMatch(text, /response-too-large|^page /m);
  });
});
