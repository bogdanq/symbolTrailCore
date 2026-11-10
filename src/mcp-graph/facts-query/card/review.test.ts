import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { reviewCard } from "./review/index.ts";
import { graphFromMaps, indexFromMaps } from "../../load.ts";
import { file } from "../fixtures.ts";
import { commit, callerGraph } from "./review/tests/fixture.ts";

describe("card review paths", () => {
  it("file outside the snapshot is not-indexed, not no-diff", () => {
    const g = graphFromMaps(
      { "a.js": file("a.js") },
      { "a.js": { facts: [] } },
      { root: "/proj" },
    );

    const text = reviewCard(g, { files: ["z.js"] });
    assert.ok(text.includes("z.js not-indexed"), text);
    assert.ok(!text.includes("no-diff"), text);
  });

  it("absolute paths preserve the raw diff and exclude reviewed consumers", () => {
    const tmp = fs.mkdtempSync(
      path.join(os.tmpdir(), "cards-review-absolute-"),
    );

    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");

    try {
      fs.writeFileSync(aPath, "export function foo() { return 1; }\n");
      fs.writeFileSync(bPath, "import { foo } from './a.js';\nfoo();\n");
      commit(tmp);
      fs.writeFileSync(aPath, "export function foo() { return 2; }\n");

      const graph = callerGraph(
        tmp,
        aPath,
        bPath,
        1,
      );

      const relative = reviewCard(graph, { files: ["a.js"] });
      const absolute = reviewCard(graph, { files: [aPath] });

      assert.equal(absolute, relative);
      assert.ok(absolute.includes("diff --git a/a.js b/a.js"), absolute);
      assert.ok(absolute.includes("b.js:2:1 call foo"), absolute);

      assert.equal(
        reviewCard(graph, { files: [aPath, bPath] }),
        reviewCard(graph, { files: ["a.js", "b.js"] }),
      );

      assert.ok(
        !reviewCard(graph, { files: [aPath, "b.js"] }).includes("call foo"),
      );
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("a snapshot inside src uses Git paths for diff and snapshot ids for sites", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-subroot-"));
    const source = path.join(tmp, "src");
    const aPath = path.join(source, "a.js");
    const bPath = path.join(source, "b.js");

    try {
      fs.mkdirSync(source);
      fs.writeFileSync(aPath, "export function foo() { return 1; }\n");
      fs.writeFileSync(bPath, "import { foo } from './a.js';\nfoo();\n");
      commit(tmp);
      fs.writeFileSync(aPath, "export function foo() { return 2; }\n");

      const graph = callerGraph(
        source,
        aPath,
        bPath,
        1,
      );

      const relative = reviewCard(graph, { files: ["a.js"] });

      assert.equal(reviewCard(graph, { files: [aPath] }), relative);

      assert.ok(
        relative.includes("diff --git a/src/a.js b/src/a.js"),
        relative,
      );

      assert.ok(relative.includes("foo  a.js:1"), relative);
      assert.ok(relative.includes("b.js:2:1 call foo"), relative);

      const indexed = indexFromMaps([{ ...graph, repo: "src" }], {
        root: tmp,
        roots: [{ name: "src", path: source }],
      });

      assert.equal(
        reviewCard(indexed, { files: [aPath], repo: "src" }),
        reviewCard(indexed, { files: ["a.js"], repo: "src" }),
      );
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("an absolute path selects its snapshot among duplicate file ids", () => {
    const roots = ["first", "second"].map((name) =>
      fs.mkdtempSync(path.join(os.tmpdir(), `cards-review-${name}-`)),
    );

    try {
      const graphs = roots.map((root) => {
        const aPath = path.join(root, "a.js");
        const bPath = path.join(root, "b.js");

        fs.writeFileSync(aPath, "export function foo() { return 1; }\n");
        fs.writeFileSync(bPath, "import { foo } from './a.js';\nfoo();\n");
        commit(root);

        return callerGraph(
          root,
          aPath,
          bPath,
          1,
        );
      });

      fs.writeFileSync(
        path.join(roots[1]!, "a.js"),
        "export function foo() { return 2; }\n",
      );

      const index = indexFromMaps(
        graphs.map((graph, position) => ({ ...graph, repo: String(position) })),
        {
          root: roots[0]!,
          roots: roots.map((root, position) => ({
            name: String(position),
            path: root,
          })),
        },
      );

      const absolute = reviewCard(index, {
        files: [path.join(roots[1]!, "a.js")],
      });

      assert.equal(absolute, reviewCard(index, { files: ["a.js"], repo: "1" }));

      assert.ok(
        absolute.includes("+export function foo() { return 2; }"),
        absolute,
      );

      assert.ok(!absolute.includes("not-indexed"), absolute);
    }

    finally {
      for (const root of roots)
        fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("absolute paths retain deleted-directory diffs and leave outside files unindexed", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-deleted-"));
    const source = path.join(tmp, "src");
    const aPath = path.join(source, "a.js");
    const bPath = path.join(tmp, "b.js");

    try {
      fs.mkdirSync(source);
      fs.writeFileSync(aPath, "export function foo() { return 1; }\n");
      fs.writeFileSync(bPath, "import { foo } from './src/a.js';\nfoo();\n");
      commit(tmp);

      const graph = callerGraph(
        tmp,
        aPath,
        bPath,
        1,
      );

      fs.rmSync(source, { recursive: true });
      const text = reviewCard(graph, { files: [aPath] });

      assert.equal(text, reviewCard(graph, { files: ["a.js"] }));
      assert.ok(text.includes("deleted file mode"), text);
      assert.ok(text.includes("  b.js\n    2:1 call foo"), text);

      assert.ok(
        reviewCard(graph, { files: [path.join(tmp, "outside.js")] }).includes(
          "not-indexed",
        ),
      );
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("clean file in the snapshot is no-diff; a call inside files is not a marker", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cards-review-"));
    const aPath = path.join(tmp, "a.js");
    const bPath = path.join(tmp, "b.js");
    fs.writeFileSync(aPath, "export function foo() {\n  return 1;\n}\n");
    fs.writeFileSync(bPath, 'import { foo } from "./a.js";\nfoo();\n');
    commit(tmp);
    fs.writeFileSync(aPath, "export function foo() {\n  return 2;\n}\n");

    try {
      const text = reviewCard(
        callerGraph(
          tmp,
          aPath,
          bPath,
          1,
        ),
        {
          files: ["a.js", "b.js"],
        },
      );

      assert.ok(text.includes("diff --git a/a.js b/a.js"), text);
      assert.ok(text.includes("-  return 1;"), text);
      assert.ok(text.includes("+  return 2;"), text);
      assert.ok(text.includes("b.js no-diff"), text);
      assert.ok(!text.includes("foo  a.js:"), text);
      assert.ok(!text.includes("b.js:2:1 call foo"), text);
    }

    finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
